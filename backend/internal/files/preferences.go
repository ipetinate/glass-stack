package files

import (
	"context"
	"errors"
	"path"
	"strings"
)

var ErrInvalidPreferences = errors.New("invalid file manager preferences")

type ExplorerSettings struct {
	ShowHidden   bool   `json:"showHidden"`
	FoldersFirst bool   `json:"foldersFirst"`
	SortOrder    string `json:"sortOrder"`
}

type SidebarItem struct {
	Name    string `json:"name"`
	Path    string `json:"path"`
	Kind    string `json:"kind"`
	Icon    string `json:"icon"`
	Visible bool   `json:"visible"`
	AddedAt int64  `json:"addedAt"`
}

type Preferences struct {
	Settings ExplorerSettings `json:"settings"`
	Sidebar  []SidebarItem    `json:"sidebar"`
}

type PreferencesRecord struct {
	Configured bool `json:"configured"`
	Preferences
}

type PreferencesStore interface {
	GetFilePreferences(context.Context, string) (Preferences, bool, error)
	SaveFilePreferences(context.Context, string, Preferences) error
}

type PreferencesService struct{ store PreferencesStore }

func NewPreferencesService(store PreferencesStore) *PreferencesService {
	return &PreferencesService{store: store}
}

func (service *PreferencesService) Get(ctx context.Context, userID string) (PreferencesRecord, error) {
	preferences, configured, err := service.store.GetFilePreferences(ctx, userID)
	if err != nil {
		return PreferencesRecord{}, err
	}
	if !configured {
		preferences = Preferences{
			Settings: ExplorerSettings{FoldersFirst: true, SortOrder: "name-asc"},
			Sidebar:  []SidebarItem{},
		}
	}
	return PreferencesRecord{Configured: configured, Preferences: preferences}, nil
}

func (service *PreferencesService) Save(ctx context.Context, userID string, preferences Preferences) error {
	if err := validatePreferences(preferences); err != nil {
		return err
	}
	return service.store.SaveFilePreferences(ctx, userID, preferences)
}

func validatePreferences(preferences Preferences) error {
	switch preferences.Settings.SortOrder {
	case "name-asc", "name-desc", "modified-desc", "modified-asc", "size-desc":
	default:
		return ErrInvalidPreferences
	}
	if len(preferences.Sidebar) > 100 {
		return ErrInvalidPreferences
	}
	seen := make(map[string]struct{}, len(preferences.Sidebar))
	for _, item := range preferences.Sidebar {
		if item.Path == "" || !strings.HasPrefix(item.Path, "/") ||
			path.Clean(item.Path) != item.Path || strings.Contains(item.Path, "\\") ||
			strings.ContainsRune(item.Path, 0) || len(item.Path) > 4096 ||
			strings.TrimSpace(item.Name) == "" || len(item.Name) > 255 ||
			len(item.Kind) > 32 || item.AddedAt < 0 {
			return ErrInvalidPreferences
		}
		switch item.Icon {
		case "folder", "root", "home", "downloads", "documents", "media", "drive", "star", "archive", "code":
		default:
			return ErrInvalidPreferences
		}
		if _, exists := seen[item.Path]; exists {
			return ErrInvalidPreferences
		}
		seen[item.Path] = struct{}{}
	}
	return nil
}
