package database

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/ipetinate/glass-stack/backend/internal/files"
)

func TestFileManagerPreferencesPersistPerUser(t *testing.T) {
	ctx := context.Background()
	databasePath := filepath.Join(t.TempDir(), "glass.db")
	db, err := Open(ctx, databasePath)
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"user-a", "user-b"} {
		_, err := db.SQL().ExecContext(ctx,
			`INSERT INTO users(id, username, username_normalized, password_hash, role,
			 created_at, updated_at, password_changed_at)
			 VALUES(?, ?, ?, 'hash', 'admin', '2026-10-21T00:00:00Z',
			 '2026-10-21T00:00:00Z', '2026-10-21T00:00:00Z')`,
			id, id, id,
		)
		if err != nil {
			t.Fatal(err)
		}
	}
	service := files.NewPreferencesService(NewFileManagerPreferencesStore(db))
	preferences := files.Preferences{
		Settings: files.ExplorerSettings{
			ShowHidden: true, FoldersFirst: false, SortOrder: "modified-desc",
		},
		Sidebar: []files.SidebarItem{{
			Name: "Projects", Path: "/Projects", Kind: "custom",
			Icon: "star", Visible: false, AddedAt: 12,
		}},
	}
	if err := service.Save(ctx, "user-a", preferences); err != nil {
		t.Fatal(err)
	}
	other, err := service.Get(ctx, "user-b")
	if err != nil {
		t.Fatal(err)
	}
	if other.Configured || len(other.Sidebar) != 0 || other.Settings.SortOrder != "name-asc" {
		t.Fatalf("another user received saved preferences: %+v", other)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := Open(ctx, databasePath)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	restored, err := files.NewPreferencesService(NewFileManagerPreferencesStore(reopened)).Get(ctx, "user-a")
	if err != nil {
		t.Fatal(err)
	}
	if !restored.Configured || !restored.Settings.ShowHidden ||
		restored.Settings.SortOrder != "modified-desc" ||
		len(restored.Sidebar) != 1 || restored.Sidebar[0].Icon != "star" ||
		restored.Sidebar[0].Visible {
		t.Fatalf("saved preferences were not restored: %+v", restored)
	}
}
