package main

import (
	"context"
	"encoding/json"
	"net/http"
	"reflect"
	"sync"
	"testing"
	"time"

	"browser-mac/internal/browsermcp"
	"browser-mac/internal/secret"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	bolt "go.etcd.io/bbolt"
)

func TestNavaSettingsDefaultsAndCAS(t *testing.T) {
	root := t.TempDir()
	first, second := &StudioBackend{root}, &StudioBackend{root}
	settings, err := first.GetSettings()
	if err != nil {
		t.Fatal(err)
	}
	if settings != defaultNavaSettings() {
		t.Fatal("wrong defaults", settings)
	}
	draft, err := first.GetDraft()
	if err != nil {
		t.Fatal(err)
	}
	draft.Items[0].Label = "Mein TV"
	draft, err = first.SaveDraft(draft.Revision, draft.Items)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = first.applySettings(0, settings, true); err == nil {
		t.Fatal("agent wrote without consent")
	}
	settings.Accent = "mint"
	var wg sync.WaitGroup
	results := make(chan error, 2)
	for _, backend := range []*StudioBackend{first, second} {
		wg.Add(1)
		go func(s *StudioBackend) { defer wg.Done(); _, e := s.SaveSettings(0, settings); results <- e }(backend)
	}
	wg.Wait()
	close(results)
	successes := 0
	for result := range results {
		if result == nil {
			successes++
		}
	}
	if successes != 1 {
		t.Fatalf("CAS writers succeeded %d times", successes)
	}
	current, err := (&StudioBackend{root}).GetSettings()
	if err != nil {
		t.Fatal(err)
	}
	if current.Accent != "mint" || current.Revision != 1 {
		t.Fatal("settings did not persist", current)
	}
	unchanged, err := first.GetDraft()
	if err != nil || !reflect.DeepEqual(draft, unchanged) {
		t.Fatal("settings changed draft", unchanged, err)
	}
	if err = first.SetAgentAllowed(true); err != nil {
		t.Fatal(err)
	}
	current.BackgroundDim = 20
	saved, err := first.applySettings(1, current, true)
	if err != nil || saved.Revision != 2 {
		t.Fatal(saved, err)
	}
	if err = second.SetAgentAllowed(false); err != nil {
		t.Fatal(err)
	}
	if _, err = first.applySettings(2, saved, true); err == nil {
		t.Fatal("revoked consent ignored")
	}
}

func TestNavaSettingsInvalidValuesAndFutureVersion(t *testing.T) {
	s := &StudioBackend{t.TempDir()}
	cases := []func(*NavaSettings){
		func(v *NavaSettings) { v.Version = 2 },
		func(v *NavaSettings) { v.Accent = "red" },
		func(v *NavaSettings) { v.LabelSize = 27 },
		func(v *NavaSettings) { v.BackgroundDim = -1 },
		func(v *NavaSettings) { v.BackgroundDim = 41 },
		func(v *NavaSettings) { v.Snap = 1 },
		func(v *NavaSettings) { v.KeyboardStep = 0 },
	}
	for i, change := range cases {
		settings := defaultNavaSettings()
		change(&settings)
		if _, err := s.SaveSettings(0, settings); err == nil {
			t.Fatalf("accepted invalid case %d", i)
		}
	}
	current, err := s.GetSettings()
	if err != nil || current.Revision != 0 {
		t.Fatal("invalid write changed settings", current, err)
	}
	future := defaultNavaSettings()
	future.Version = 2
	raw, _ := json.Marshal(future)
	if err = s.transact(func(bucket *bolt.Bucket) error { return bucket.Put([]byte("nava-settings"), raw) }); err != nil {
		t.Fatal(err)
	}
	if _, err = s.GetSettings(); err == nil {
		t.Fatal("unknown version accepted")
	}
	if _, err = s.SaveSettings(0, defaultNavaSettings()); err == nil {
		t.Fatal("unknown version overwritten")
	}
}

func TestNavaSettingsMCPTransport(t *testing.T) {
	configHome := t.TempDir()
	t.Setenv("APPDATA", configHome)
	t.Setenv("HOME", configHome)
	t.Setenv("LUNA_TEST_MODE", "1")
	backend, err := studioBackend()
	if err != nil {
		t.Fatal(err)
	}
	store := secret.New(backend.root)
	manager := browsermcp.New(store, new(App).mcpDispatch)
	defer manager.Close()
	if err = manager.Configure(true); err != nil {
		t.Fatal(err)
	}
	raw, ok, err := store.Get("mcp-server.json")
	if err != nil || !ok {
		t.Fatal(err)
	}
	var cfg browsermcp.Config
	if err = json.Unmarshal([]byte(raw), &cfg); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	client := mcp.NewClient(&mcp.Implementation{Name: "nava-settings-test", Version: "1"}, nil)
	session, err := client.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: cfg.Endpoint, HTTPClient: &http.Client{Transport: studioTestAuth{cfg.Token}}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer session.Close()
	tools, err := session.ListTools(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	found := 0
	for _, tool := range tools.Tools {
		if tool.Name == "opennava_settings_get" || tool.Name == "opennava_settings_update" {
			found++
		}
	}
	if found != 2 {
		t.Fatal("settings tools missing")
	}
	call := func(name string, args any) *mcp.CallToolResult {
		t.Helper()
		r, e := session.CallTool(ctx, &mcp.CallToolParams{Name: name, Arguments: args})
		if e != nil {
			t.Fatal(e)
		}
		return r
	}
	read := call("opennava_settings_get", map[string]any{})
	if read.IsError {
		t.Fatal(read)
	}
	var settings NavaSettings
	if err = json.Unmarshal([]byte(read.Content[0].(*mcp.TextContent).Text), &settings); err != nil {
		t.Fatal(err)
	}
	settings.LabelSize = 32
	if !call("opennava_settings_update", settings).IsError {
		t.Fatal("settings written before opt-in")
	}
	if err = backend.SetAgentAllowed(true); err != nil {
		t.Fatal(err)
	}
	if call("opennava_settings_update", settings).IsError {
		t.Fatal("authorized update failed")
	}
	if !call("opennava_settings_update", settings).IsError {
		t.Fatal("stale settings accepted")
	}
	settings.Revision = 1
	settings.Accent = "red"
	if !call("opennava_settings_update", settings).IsError {
		t.Fatal("invalid enum accepted")
	}
	settingsJSON, _ := json.Marshal(defaultNavaSettings())
	var extra map[string]any
	json.Unmarshal(settingsJSON, &extra)
	extra["revision"] = 1
	extra["execute"] = "ignored"
	if !call("opennava_settings_update", extra).IsError {
		t.Fatal("unknown field accepted")
	}
	delete(extra, "execute")
	delete(extra, "reduceMotion")
	if !call("opennava_settings_update", extra).IsError {
		t.Fatal("missing field accepted")
	}
	persisted, err := backend.GetSettings()
	if err != nil || persisted.Revision != 1 || persisted.LabelSize != 32 {
		t.Fatal("settings state", persisted, err)
	}
	if err = backend.SetAgentAllowed(false); err != nil {
		t.Fatal(err)
	}
	if !call("opennava_settings_update", persisted).IsError {
		t.Fatal("revocation ignored")
	}
}
