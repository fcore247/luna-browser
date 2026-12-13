package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"sync"
	"testing"
	"time"

	"browser-mac/internal/browsermcp"
	"browser-mac/internal/secret"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	bolt "go.etcd.io/bbolt"
)

func TestStudioConcurrentRevisionAndPersistence(t *testing.T) {
	root := t.TempDir()
	first, second := &StudioBackend{root}, &StudioBackend{root}
	draft, err := first.GetDraft()
	if err != nil {
		t.Fatal(err)
	}
	if draft.Version != 1 || draft.Revision != 0 || len(draft.Items) != 4 {
		t.Fatal(draft)
	}
	allowed, err := second.AgentAllowed()
	if err != nil || allowed {
		t.Fatal("write consent must default off", allowed, err)
	}
	if _, err = first.apply(0, draft.Items, true); err == nil {
		t.Fatal("agent wrote without consent")
	}
	if err = first.SetAgentAllowed(true); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	results := make(chan error, 2)
	for _, backend := range []*StudioBackend{first, second} {
		wg.Add(1)
		go func(s *StudioBackend) { defer wg.Done(); _, e := s.apply(0, draft.Items, true); results <- e }(backend)
	}
	wg.Wait()
	close(results)
	successes := 0
	for err = range results {
		if err == nil {
			successes++
		}
	}
	if successes != 1 {
		t.Fatalf("CAS writers succeeded %d times", successes)
	}
	current, err := (&StudioBackend{root}).GetDraft()
	if err != nil || current.Revision != 1 {
		t.Fatal(current, err)
	}
	if err = second.SetAgentAllowed(false); err != nil {
		t.Fatal(err)
	}
	if _, err = first.apply(1, current.Items, true); err == nil {
		t.Fatal("revoked consent was ignored")
	}
	if _, err = second.SaveDraft(1, []StudioItem{searchTile()}); err != nil {
		t.Fatal("user can still edit", err)
	}
}

func TestStudioValidationAndLogo(t *testing.T) {
	s := &StudioBackend{t.TempDir()}
	base := StudioItem{ID: "link", Kind: "link", Label: "Programm", X: 40, Y: 100, W: 240, H: 90}
	for _, address := range []string{"javascript:alert(1)", "file:///tmp/a", "https://", "//example.org/", "https://u:p@example.org/", "https://example.org\\evil", "https://example.org/\u00a0"} {
		v := base
		v.URL = address
		if _, err := s.SaveDraft(0, []StudioItem{v}); err == nil {
			t.Fatalf("accepted URL %q", address)
		}
	}
	for _, address := range []string{"https://example.org/programm#heute", "http://127.0.0.1:8080/a?b=c", "https://example.org/ü"} {
		if !validStudioURL(address) {
			t.Fatalf("valid URL rejected %q", address)
		}
	}
	base.URL = "https://example.org/programm"
	if _, err := s.SaveDraft(0, []StudioItem{base, base}); err == nil {
		t.Fatal("duplicate ID")
	}
	base.X = 1280
	if _, err := s.SaveDraft(0, []StudioItem{base}); err == nil {
		t.Fatal("out of bounds")
	}
	if _, err := s.ImportLogo(base64.StdEncoding.EncodeToString([]byte("<svg/>"))); err == nil {
		t.Fatal("active image accepted")
	}
	img := image.NewNRGBA(image.Rect(0, 0, 2, 2))
	img.Set(0, 0, color.NRGBA{255, 0, 0, 255})
	var encoded bytes.Buffer
	if err := png.Encode(&encoded, img); err != nil {
		t.Fatal(err)
	}
	id, err := s.ImportLogo(base64.StdEncoding.EncodeToString(encoded.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	again, err := s.ImportLogo(base64.StdEncoding.EncodeToString(encoded.Bytes()))
	if err != nil || again != id {
		t.Fatal("dedup", again, err)
	}
	if _, err = s.ReadLogo("../x"); err == nil {
		t.Fatal("path accepted")
	}
	if _, err = s.ReadLogo(id); err != nil {
		t.Fatal(err)
	}
	logo := StudioItem{ID: "logo", Kind: "logo", Label: "Logo", W: 100, H: 100, Logo: id}
	if _, err = s.SaveDraft(0, []StudioItem{logo, searchTile()}); err != nil {
		t.Fatal(err)
	}
	if err = s.transact(func(b *bolt.Bucket) error {
		return b.Put([]byte("draft"), []byte(`{"version":2,"revision":1,"items":[]}`))
	}); err != nil {
		t.Fatal(err)
	}
	if _, err = s.GetDraft(); err == nil {
		t.Fatal("future schema accepted")
	}
	if _, err = s.SaveDraft(1, []StudioItem{}); err == nil {
		t.Fatal("future schema overwritten")
	}
}

type studioTestAuth struct{ token string }

func (a studioTestAuth) RoundTrip(request *http.Request) (*http.Response, error) {
	request = request.Clone(request.Context())
	request.Header.Set("Authorization", "Bearer "+a.token)
	return http.DefaultTransport.RoundTrip(request)
}
func TestStudioMCPTransportPermissions(t *testing.T) {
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
	response, err := http.Post(cfg.Endpoint, "application/json", nil)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != 401 {
		t.Fatal("unauthenticated MCP accepted")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	client := mcp.NewClient(&mcp.Implementation{Name: "studio-permission-test", Version: "1"}, nil)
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
		if tool.Name == "opennava_studio_get_draft" || tool.Name == "opennava_studio_apply_edits" {
			found++
		}
	}
	if found != 2 {
		t.Fatal("missing tools")
	}
	call := func(name string, args any) *mcp.CallToolResult {
		t.Helper()
		r, e := session.CallTool(ctx, &mcp.CallToolParams{Name: name, Arguments: args})
		if e != nil {
			t.Fatal(e)
		}
		return r
	}
	read := call("opennava_studio_get_draft", map[string]any{})
	if read.IsError {
		t.Fatal(read)
	}
	var draft StudioDraft
	if err = json.Unmarshal([]byte(read.Content[0].(*mcp.TextContent).Text), &draft); err != nil {
		t.Fatal(err)
	}
	args := map[string]any{"revision": draft.Revision, "items": draft.Items}
	if !call("opennava_studio_apply_edits", args).IsError {
		t.Fatal("write before opt-in")
	}
	if err = backend.SetAgentAllowed(true); err != nil {
		t.Fatal(err)
	}
	if call("opennava_studio_apply_edits", args).IsError {
		t.Fatal("authorized write failed")
	}
	if !call("opennava_studio_apply_edits", args).IsError {
		t.Fatal("stale revision accepted")
	}
	args["revision"] = 1
	args["items"] = []StudioItem{{ID: "bad", Kind: "link", Label: "Bad", W: 100, H: 100, URL: "javascript:alert(1)"}}
	if !call("opennava_studio_apply_edits", args).IsError {
		t.Fatal("invalid URL accepted")
	}
	current, err := backend.GetDraft()
	if err != nil || current.Revision != 1 {
		t.Fatal("failed mutation changed state", err)
	}
	if err = backend.SetAgentAllowed(false); err != nil {
		t.Fatal(err)
	}
	args["items"] = draft.Items
	if !call("opennava_studio_apply_edits", args).IsError {
		t.Fatal("revocation ignored")
	}
}

func TestStudioSearchTileStaysOnTheStartScreen(t *testing.T) {
	s := &StudioBackend{t.TempDir()}
	small := searchTile()
	small.X, small.Y, small.W, small.H = 64, 468, 178, 156
	if _, err := s.SaveDocument(0, []StudioItem{small}, defaultMenu(), nil); err != nil {
		t.Fatal("moving and shrinking to one cell must work", err)
	}
	if _, err := s.SaveDocument(1, []StudioItem{}, defaultMenu(), nil); err == nil {
		t.Fatal("search tile was removed")
	}
	page := StudioPage{ID: "p-test", Title: "Test", Items: []StudioItem{searchTile()}}
	if _, err := s.SaveDocument(1, []StudioItem{small}, defaultMenu(), []StudioPage{page}); err == nil {
		t.Fatal("search tile on an own page")
	}
}
