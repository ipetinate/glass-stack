package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"syscall"

	"github.com/ipetinate/glass-stack/backend/internal/app"
)

var version = "dev"

func main() {
	if len(os.Args) > 1 && os.Args[1] == "setup-link" {
		if err := printSetupLink(os.Args[2:], os.Stdout); err != nil {
			slog.Error("could not generate setup link", "error", err)
			os.Exit(1)
		}
		return
	}
	if len(os.Args) == 2 && os.Args[1] == "--version" {
		fmt.Println("glassd", version)
		return
	}
	application, err := app.New()
	if err != nil {
		slog.Error("failed to initialize glassd", "error", err)
		os.Exit(1)
	}

	context, stop := signal.NotifyContext(
		context.Background(),
		os.Interrupt,
		syscall.SIGTERM,
	)
	defer stop()

	if err := application.Run(context); err != nil {
		slog.Error("glassd stopped with error", "error", err)
		os.Exit(1)
	}
}
