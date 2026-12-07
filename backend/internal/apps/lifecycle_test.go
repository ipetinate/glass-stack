package apps

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"
)

// TestAppLifecycleE2E drives the full install → update → edit → remove →
// reinstall cycle through the real Installer, using a fake command runner in
// place of Docker. It validates the persisted instance/operation state machine,
// the project artifacts, the async executor side effects, and that an app can
// be cleanly reinstalled after removal.
func TestAppLifecycleE2E(t *testing.T) {
	store := newMemoryStore()
	projectRoot := t.TempDir()
	publisher := &fakePublisher{}
	runner := &fakeRunner{
		available: true,
		states:    []ServiceStatus{{Name: "uptime-kuma-1", State: "running", Health: "healthy"}},
	}
	service := fixedService(store, runner, projectRoot, publisher)

	// install
	installOperation, err := service.Install(
		context.Background(),
		InstallRequest{AppID: "uptime-kuma", Mode: "standard"},
	)
	if err != nil {
		t.Fatal(err)
	}
	if installOperation.Kind != OperationKindInstall || installOperation.Status != OperationQueued {
		t.Fatalf("install operation = %+v", installOperation)
	}

	loaded := waitForFinalOperation(t, store, installOperation.ID)
	if loaded.Status != OperationSucceeded || loaded.Progress != 100 {
		t.Fatalf("install final = %+v", loaded)
	}
	waitFor(t, "installed event", func() bool { return publisher.published("glass.apps.installed") })

	instance, err := store.LoadInstance(context.Background(), "uptime-kuma")
	if err != nil {
		t.Fatal(err)
	}
	if instance.Status != InstanceInstalled || instance.ComposeHash == "" {
		t.Fatalf("instance after install = %+v", instance)
	}
	if runner.applyCount() != 1 {
		t.Fatalf("applyCalls after install = %d", runner.applyCount())
	}
	if composeFile, err := os.ReadFile(
		projectRoot + "/uptime-kuma/docker-compose.yaml",
	); err != nil || string(composeFile) != fixtureCompose {
		t.Fatalf("written compose after install: err=%v\ndiffers:\n%s", err, composeFile)
	}

	// update
	updateOperation, err := service.Update(context.Background(), "uptime-kuma")
	if err != nil {
		t.Fatal(err)
	}
	loaded = waitForFinalOperation(t, store, updateOperation.ID)
	if loaded.Status != OperationSucceeded || loaded.Kind != OperationKindUpdate {
		t.Fatalf("update final = %+v", loaded)
	}
	waitFor(t, "updated event", func() bool { return publisher.published("glass.apps.updated") })
	if runner.applyCount() != 2 {
		t.Fatalf("applyCalls after update = %d", runner.applyCount())
	}
	instance, err = store.LoadInstance(context.Background(), "uptime-kuma")
	if err != nil || instance.Status != InstanceInstalled || instance.Runtime != RuntimeRunning {
		t.Fatalf("instance after update = %+v, err = %v", instance, err)
	}

	// edit with new options
	editOperation, err := service.Edit(
		context.Background(),
		"uptime-kuma",
		"custom",
		InstallOptions{Port: 9090, Volume: "vol"},
	)
	if err != nil {
		t.Fatal(err)
	}
	loaded = waitForFinalOperation(t, store, editOperation.ID)
	if loaded.Status != OperationSucceeded || loaded.Kind != OperationKindEdit {
		t.Fatalf("edit final = %+v", loaded)
	}
	waitFor(t, "edited event", func() bool { return publisher.published("glass.apps.edited") })
	instance, err = store.LoadInstance(context.Background(), "uptime-kuma")
	if err != nil {
		t.Fatal(err)
	}
	if instance.Options.Port != 9090 || instance.Options.Volume != "vol" {
		t.Fatalf("options after edit = %+v", instance.Options)
	}
	composeFile, err := os.ReadFile(projectRoot + "/uptime-kuma/docker-compose.yaml")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(composeFile), "name: vol") {
		t.Fatalf("edited compose should inject the volume option:\n%s", composeFile)
	}

	// remove
	removeOperation, err := service.Remove(context.Background(), RemoveRequest{
		AppID:      "uptime-kuma",
		Containers: true,
		Images:     true,
		Config:     true,
		Data:       true,
	})
	if err != nil {
		t.Fatal(err)
	}
	loaded = waitForFinalOperation(t, store, removeOperation.ID)
	if loaded.Status != OperationSucceeded || loaded.Kind != OperationKindRemove {
		t.Fatalf("remove final = %+v", loaded)
	}
	waitFor(t, "removed event", func() bool { return publisher.published("glass.apps.removed") })
	if downs := runner.downs(); len(downs) != 1 || !downs[0] {
		t.Fatalf("down calls after remove = %v", downs)
	}
	if images := runner.images(); len(images) != 1 || images[0] != "louislam/uptime-kuma:1.23.16" {
		t.Fatalf("removed images = %v", images)
	}
	if _, err := os.Stat(projectRoot + "/uptime-kuma"); !os.IsNotExist(err) {
		t.Fatalf("project dir survived remove: %v", err)
	}
	if _, err := store.LoadInstance(context.Background(), "uptime-kuma"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("instance survived remove, err = %v", err)
	}

	// reinstall proves the remove left a clean slate
	reinstallOperation, err := service.Install(
		context.Background(),
		InstallRequest{AppID: "uptime-kuma"},
	)
	if err != nil {
		t.Fatal(err)
	}
	loaded = waitForFinalOperation(t, store, reinstallOperation.ID)
	if loaded.Status != OperationSucceeded || loaded.Progress != 100 {
		t.Fatalf("reinstall final = %+v", loaded)
	}
	instance, err = store.LoadInstance(context.Background(), "uptime-kuma")
	if err != nil || instance.Status != InstanceInstalled {
		t.Fatalf("instance after reinstall = %+v, err = %v", instance, err)
	}
}