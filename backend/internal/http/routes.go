package httpserver

import (
	"context"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/ipetinate/glass-stack/backend/internal/auth"
	"github.com/ipetinate/glass-stack/backend/internal/containers"
	"github.com/ipetinate/glass-stack/backend/internal/events"
	"github.com/ipetinate/glass-stack/backend/internal/files"
	"github.com/ipetinate/glass-stack/backend/internal/host"
	"github.com/ipetinate/glass-stack/backend/internal/http/handlers"
	"github.com/ipetinate/glass-stack/backend/internal/settings"
	"github.com/ipetinate/glass-stack/backend/internal/store"
	systeminfo "github.com/ipetinate/glass-stack/backend/internal/system"
	"github.com/ipetinate/glass-stack/backend/internal/terminal"
)

type Runtime struct {
	Broker             *events.Broker
	Metrics            MetricsRunner
	Host               handlers.HostReader
	Storage            handlers.StorageReader
	MetricPeriod       time.Duration
	Logger             *slog.Logger
	Auth               *auth.Service
	Settings           *settings.Service
	Store              *store.Service
	Containers         handlers.ContainerOperations
	Apps               handlers.AppsService
	Database           ControlPlaneDatabase
	Terminal           *terminal.Registry
	Files              *files.Service
	OperatorFiles      *files.Service
	OperatorFilesWrite bool
	FilePreferences    *files.PreferencesService
	Address            string
	AllowedOrigins     []string
}

type MetricsRunner interface {
	Run(context.Context, events.Publisher, time.Duration) error
}

type ControlPlaneDatabase interface {
	QuickCheck(context.Context) error
	DropAllTables(context.Context) error
	Close() error
}

func NewRuntime() *Runtime {
	temperatureCollector := systeminfo.NewTemperatureCollector()
	ioCollector := systeminfo.NewIOCollector()
	cpuCollector := systeminfo.NewCPUCollector()
	gpuCollector := systeminfo.NewGPUCollector()

	return &Runtime{
		Broker: events.NewBroker(64, 8),
		Metrics: host.NewMetricsService(
			temperatureCollector,
			ioCollector,
			cpuCollector,
			gpuCollector,
		),
		Host:         systeminfo.NewHostCollector(),
		Storage:      host.StorageCollector{},
		MetricPeriod: time.Second,
	}
}

func NewRouter() http.Handler {
	return NewRouterWithRuntime(NewRuntime())
}

func NewRouterWithRuntime(runtime *Runtime) http.Handler {
	router := chi.NewRouter()
	router.Use(RequestID)
	router.Use(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("X-Frame-Options", "DENY")
			if strings.HasPrefix(r.URL.Path, "/api/") {
				w.Header().Set("Cache-Control", "no-store")
			}
			next.ServeHTTP(w, r)
		})
	})
	if runtime.Logger != nil {
		router.Use(RequestLogger(runtime.Logger))
	}

	router.Use(CORS(
		allowedOrigins(runtime)...,
	))

	router.Get("/api/health", handlers.Health)
	router.Get("/api/ready", func(response http.ResponseWriter, request *http.Request) {
		if runtime.Database != nil {
			if err := runtime.Database.QuickCheck(request.Context()); err != nil {
				writeHTTPError(response, request, http.StatusServiceUnavailable, "not_ready", "The control-plane database is not ready.")
				return
			}
		}
		handlers.Health(response, request)
	})

	if runtime.Auth == nil {
		registerLegacyProductRoutes(router, runtime)
		return router
	}

	authHandler := handlers.NewAuthHandler(runtime.Auth, setAuthCookies, clearAuthCookies)
	publicAuthLimit := RateLimit(10, time.Minute)
	passwordCheckLimit := RateLimit(20, time.Minute)
	unlockLimit := RateLimit(10, time.Minute)
	router.Route("/api/v1", func(api chi.Router) {
		api.Get("/setup/status", authHandler.SetupStatus)
		api.With(publicAuthLimit).Post("/setup/token/validate", authHandler.ValidateSetupToken)
		api.With(passwordCheckLimit).Post(
			"/auth/password/check",
			authHandler.CheckPassword,
		)
		api.With(publicAuthLimit).Post("/setup/totp", authHandler.BeginSetupTOTP)
		api.With(publicAuthLimit).Post("/setup/complete", authHandler.CompleteSetup)
		api.With(publicAuthLimit).Post("/auth/login", authHandler.Login)
		api.With(publicAuthLimit).Post("/auth/totp", authHandler.CompleteMFA)
		api.Get("/auth/session", authHandler.Session)
		api.With(publicAuthLimit).Get("/auth/identities", authHandler.Identities)
		api.With(publicAuthLimit).Get("/invitations/status", authHandler.InvitationStatus)
		api.With(publicAuthLimit).Post("/invitations/totp", authHandler.BeginInvitationTOTP)
		api.With(publicAuthLimit).Post("/invitations/accept", authHandler.AcceptInvitation)

		if runtime.Store != nil {
			storeHandler := handlers.NewStoreHandler(runtime.Store, runtime.Logger, func(ctx context.Context) string {
				sessionUser, ok := AuthenticatedSession(ctx)
				if !ok {
					return ""
				}
				return sessionUser.User.Username
			})
			api.Post("/store/reviews/session", storeHandler.StartReviewLogin)
			api.Get("/store/reviews/session", storeHandler.ReviewSession)
			api.Delete("/store/reviews/session", storeHandler.CancelReviewLogin)
		}

		api.Group(func(protected chi.Router) {
			protected.Use(RequireAuthentication(runtime.Auth))
			protected.Use(RequireCSRF(runtime.Auth, allowedOrigins(runtime)...))

			protected.Post("/auth/logout", authHandler.Logout)
			protected.With(unlockLimit).Post("/auth/unlock", func(response http.ResponseWriter, request *http.Request) {
				session, _ := AuthenticatedSession(request.Context())
				authHandler.Unlock(response, request, session)
			})
			protected.Put("/auth/password", func(response http.ResponseWriter, request *http.Request) {
				session, _ := AuthenticatedSession(request.Context())
				authHandler.ChangePassword(response, request, session.User)
			})
			protected.Get("/events", handlers.EventStream(runtime.Broker))
			protected.Get("/host", handlers.Host(runtime.Host))
			protected.Get("/storage", handlers.Storage(runtime.Storage))
			if runtime.Files != nil {
				fileHandler := handlers.NewFilesHandler(runtime.Files)
				operatorHandler := handlers.NewFilesHandler(runtime.OperatorFiles)
				dispatchFiles := func(admin http.HandlerFunc, operator func(*handlers.FilesHandler, http.ResponseWriter, *http.Request)) http.HandlerFunc {
					return func(w http.ResponseWriter, r *http.Request) {
						session, _ := AuthenticatedSession(r.Context())
						if session.User.Role == auth.RoleAdmin {
							admin(w, r)
							return
						}
						if runtime.OperatorFiles == nil || (r.Method != http.MethodGet && !runtime.OperatorFilesWrite) {
							writeHTTPError(w, r, http.StatusForbidden, "file_access_denied", "This file operation is not permitted.")
							return
						}
						operator(operatorHandler, w, r)
					}
				}
				fileRoutes := protected.With(RequireRole(auth.RoleAdmin, auth.RoleOperator))
				fileRoutes.Get("/files", dispatchFiles(fileHandler.List, (*handlers.FilesHandler).List))
				fileRoutes.Get("/files/locations", dispatchFiles(fileHandler.Locations, (*handlers.FilesHandler).Locations))
				fileRoutes.Get("/files/metadata", dispatchFiles(fileHandler.Metadata, (*handlers.FilesHandler).Metadata))
				fileRoutes.Get("/files/size", dispatchFiles(fileHandler.Size, (*handlers.FilesHandler).Size))
				fileRoutes.Get("/files/content", dispatchFiles(fileHandler.Content, (*handlers.FilesHandler).Content))
				fileRoutes.Post("/files/folders", dispatchFiles(fileHandler.CreateFolder, (*handlers.FilesHandler).CreateFolder))
				fileRoutes.Post("/files/upload", dispatchFiles(fileHandler.Upload, (*handlers.FilesHandler).Upload))
				fileRoutes.Patch("/files/rename", dispatchFiles(fileHandler.Rename, (*handlers.FilesHandler).Rename))
				fileRoutes.Post("/files/transfer", dispatchFiles(fileHandler.Transfer, (*handlers.FilesHandler).Transfer))
				fileRoutes.Delete("/files", dispatchFiles(fileHandler.Delete, (*handlers.FilesHandler).Delete))
			}
			if runtime.FilePreferences != nil {
				preferencesHandler := handlers.NewFilesPreferencesHandler(runtime.FilePreferences)
				protected.Get("/files/preferences", func(response http.ResponseWriter, request *http.Request) {
					session, _ := AuthenticatedSession(request.Context())
					preferencesHandler.Get(response, request, session.User.ID)
				})
				protected.Put("/files/preferences", func(response http.ResponseWriter, request *http.Request) {
					session, _ := AuthenticatedSession(request.Context())
					preferencesHandler.Put(response, request, session.User.ID)
				})
			}

			if runtime.Settings != nil {
				settingsHandler := handlers.NewSettingsHandler(runtime.Settings)
				protected.Get("/users/me/preferences", func(response http.ResponseWriter, request *http.Request) {
					session, _ := AuthenticatedSession(request.Context())
					settingsHandler.GetPreferences(response, request, session.User.ID)
				})
				protected.Patch("/users/me/preferences", func(response http.ResponseWriter, request *http.Request) {
					session, _ := AuthenticatedSession(request.Context())
					settingsHandler.UpdatePreferences(response, request, session.User.ID)
				})
				protected.Get(
					"/wallpapers/capabilities",
					settingsHandler.WallpaperCapabilities,
				)
				protected.Get("/wallpapers/search", settingsHandler.SearchWallpapers)
				protected.Post("/wallpapers/unsplash", func(response http.ResponseWriter, request *http.Request) {
					session, _ := AuthenticatedSession(request.Context())
					settingsHandler.SaveUnsplash(response, request, session.User.ID)
				})
				protected.Post("/wallpapers/uploads", func(response http.ResponseWriter, request *http.Request) {
					session, _ := AuthenticatedSession(request.Context())
					settingsHandler.UploadWallpaper(response, request, session.User.ID)
				})
				protected.Get("/wallpapers/{wallpaperID}", func(response http.ResponseWriter, request *http.Request) {
					session, _ := AuthenticatedSession(request.Context())
					settingsHandler.GetWallpaper(
						response,
						request,
						session.User.ID,
						chi.URLParam(request, "wallpaperID"),
					)
				})
				protected.Get("/wallpapers/{wallpaperID}/media", func(response http.ResponseWriter, request *http.Request) {
					session, _ := AuthenticatedSession(request.Context())
					settingsHandler.WallpaperMedia(
						response,
						request,
						session.User.ID,
						chi.URLParam(request, "wallpaperID"),
					)
				})
			}

			if runtime.Store != nil {
				storeHandler := handlers.NewStoreHandler(runtime.Store, runtime.Logger, func(ctx context.Context) string {
					sessionUser, ok := AuthenticatedSession(ctx)
					if !ok {
						return ""
					}
					return sessionUser.User.Username
				})
				protected.Get("/catalog/apps", storeHandler.Catalog)
				protected.Get("/catalog/apps/{appID}", storeHandler.Application)
				protected.Post("/catalog/apps/{appID}/reviews", storeHandler.CreateReview)
				protected.Put("/catalog/apps/{appID}/reviews", storeHandler.EditReview)
				protected.Post("/store/sync", storeHandler.Sync)
				protected.Get(
					"/store/apps/{appID}/assets/{file}",
					storeHandler.Asset,
				)
			}

			protected.With(RequireRole(auth.RoleAdmin)).Post(
				"/invitations",
				func(response http.ResponseWriter, request *http.Request) {
					session, _ := AuthenticatedSession(request.Context())
					authHandler.CreateInvitation(response, request, session.User)
				},
			)
			protected.With(RequireRole(auth.RoleAdmin)).Get(
				"/users",
				func(response http.ResponseWriter, request *http.Request) {
					session, _ := AuthenticatedSession(request.Context())
					authHandler.ListUsers(response, request, session.User)
				},
			)
			protected.With(RequireRole(auth.RoleAdmin)).Post(
				"/users/totp",
				func(response http.ResponseWriter, request *http.Request) {
					session, _ := AuthenticatedSession(request.Context())
					authHandler.BeginUserTOTP(response, request, session.User)
				},
			)
			protected.With(RequireRole(auth.RoleAdmin)).Post(
				"/users",
				func(response http.ResponseWriter, request *http.Request) {
					session, _ := AuthenticatedSession(request.Context())
					authHandler.CreateUser(response, request, session.User)
				},
			)
			protected.With(RequireRole(auth.RoleAdmin)).Patch(
				"/users/{userID}/role",
				func(response http.ResponseWriter, request *http.Request) {
					session, _ := AuthenticatedSession(request.Context())
					authHandler.ChangeUserRole(
						response,
						request,
						session.User,
						chi.URLParam(request, "userID"),
					)
				},
			)
			protected.With(RequireRole(auth.RoleAdmin)).Delete(
				"/users/{userID}",
				func(response http.ResponseWriter, request *http.Request) {
					session, _ := AuthenticatedSession(request.Context())
					authHandler.DeleteUser(
						response,
						request,
						session.User,
						chi.URLParam(request, "userID"),
					)
				},
			)

			if runtime.Containers != nil {
				protected.Get("/docker/status", handlers.DockerStatus(runtime.Containers))
				protected.Get("/docker/events", handlers.DockerEvents(runtime.Containers))
				protected.Get("/containers", handlers.ContainersList(runtime.Containers))
				protected.Get("/containers/{id}", handlers.ContainerDetail(runtime.Containers))
				protected.Post("/containers/{id}/start", handlers.ContainerLifecycle(runtime.Containers, containers.LifecycleStart))
				protected.Post("/containers/{id}/stop", handlers.ContainerLifecycle(runtime.Containers, containers.LifecycleStop))
				protected.Post("/containers/{id}/restart", handlers.ContainerLifecycle(runtime.Containers, containers.LifecycleRestart))
				protected.Get("/containers/{id}/logs", handlers.ContainerLogs(runtime.Containers))
				protected.Get("/containers/{id}/stats", handlers.ContainerStats(runtime.Containers))
			}

			if runtime.Apps != nil {
				appAudit := func(
					requestContext context.Context,
					action string,
					target string,
					result string,
					metadata map[string]any,
				) {
					var actorUserID string
					if sessionUser, ok := AuthenticatedSession(requestContext); ok {
						actorUserID = sessionUser.User.ID
					}
					runtime.Auth.RecordAudit(
						requestContext,
						actorUserID,
						action,
						target,
						result,
						metadata,
					)
				}
				protected.Get("/apps", handlers.AppsList(runtime.Apps))
				protected.Get("/apps/{appId}", handlers.AppDetail(runtime.Apps))
				protected.With(RequireRole(auth.RoleAdmin)).Post(
					"/apps/install",
					handlers.InstallApp(runtime.Apps, appAudit),
				)
				protected.Get("/apps/install/{operationId}", handlers.InstallOperationStatus(runtime.Apps))
				protected.Get("/apps/events", handlers.OperationEventStream(runtime.Broker))
				protected.With(RequireRole(auth.RoleAdmin)).Post(
					"/apps/{appId}/update",
					handlers.UpdateApp(runtime.Apps, appAudit),
				)
				protected.With(RequireRole(auth.RoleAdmin)).Patch(
					"/apps/{appId}",
					handlers.EditApp(runtime.Apps, appAudit),
				)
				protected.With(RequireRole(auth.RoleAdmin)).Post(
					"/apps/{appId}/remove",
					handlers.RemoveApp(runtime.Apps, appAudit),
				)
			}

			adminHandler := handlers.NewAdminHandler(runtime.Database)

			if runtime.Terminal != nil {
				terminalHandler := handlers.NewTerminalHandler(
					runtime.Terminal,
					runtime.Auth,
					allowedOrigins(runtime),
					runtime.Logger,
				)
				sessionUser := func(request *http.Request) auth.SessionUser {
					session, _ := AuthenticatedSession(request.Context())
					return session
				}
				terminalCreateLimit := RateLimit(10, time.Minute)
				terminalGroup := protected.With(
					RequireRole(auth.RoleAdmin, auth.RoleOperator),
				)
				terminalGroup.Get("/terminal/capabilities", terminalHandler.Capabilities)
				terminalGroup.With(terminalCreateLimit).Post(
					"/terminal/sessions",
					func(response http.ResponseWriter, request *http.Request) {
						terminalHandler.CreateSession(response, request, sessionUser(request).User.ID)
					},
				)
				terminalGroup.Get(
					"/terminal/sessions",
					func(response http.ResponseWriter, request *http.Request) {
						terminalHandler.ListSessions(response, request, sessionUser(request).User.ID)
					},
				)
				terminalGroup.Get(
					"/terminal/sessions/{sessionId}",
					func(response http.ResponseWriter, request *http.Request) {
						terminalHandler.GetSession(
							response,
							request,
							sessionUser(request).User.ID,
							chi.URLParam(request, "sessionId"),
						)
					},
				)
				terminalGroup.Delete(
					"/terminal/sessions/{sessionId}",
					func(response http.ResponseWriter, request *http.Request) {
						terminalHandler.KillSession(
							response,
							request,
							sessionUser(request).User.ID,
							chi.URLParam(request, "sessionId"),
						)
					},
				)
				terminalGroup.Patch(
					"/terminal/sessions/{sessionId}",
					func(response http.ResponseWriter, request *http.Request) {
						terminalHandler.UpdateSession(
							response,
							request,
							sessionUser(request).User.ID,
							chi.URLParam(request, "sessionId"),
						)
					},
				)
				terminalGroup.Get(
					"/terminal/sessions/{sessionId}/attach",
					func(response http.ResponseWriter, request *http.Request) {
						terminalHandler.Attach(
							response,
							request,
							sessionUser(request),
							chi.URLParam(request, "sessionId"),
						)
					},
				)
			}
			protected.With(RequireRole(auth.RoleAdmin)).Post(
				"/admin/reset",
				func(response http.ResponseWriter, request *http.Request) {
					adminHandler.ResetSystem(response, request)
					clearAuthCookies(response, request)
				},
			)
		})
	})

	// Compatibility aliases remain authenticated while the frontend migrates
	// its existing dashboard calls to /api/v1.
	router.Group(func(protected chi.Router) {
		protected.Use(RequireAuthentication(runtime.Auth))
		protected.Get("/api/events", handlers.EventStream(runtime.Broker))
		protected.Get("/api/host", handlers.Host(runtime.Host))
		protected.Get("/api/storage", handlers.Storage(runtime.Storage))
	})

	return router
}

func registerLegacyProductRoutes(router chi.Router, runtime *Runtime) {
	router.Get("/api/events", handlers.EventStream(runtime.Broker))
	router.Get("/api/host", handlers.Host(runtime.Host))
	router.Get("/api/storage", handlers.Storage(runtime.Storage))
}

func allowedOrigins(runtime *Runtime) []string {
	if len(runtime.AllowedOrigins) > 0 {
		return runtime.AllowedOrigins
	}
	return []string{"http://localhost:8080", "http://127.0.0.1:8080"}
}
