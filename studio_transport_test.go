package main

import (
	"browser-mac/internal/browsermcp"
	"browser-mac/internal/secret"
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"testing"
)

// Private stdio harness for the editor integration test. No test RPC is shipped.
func TestStudioTransportFixture(t *testing.T) {
	if os.Getenv("LUNA_STUDIO_FIXTURE") != "1" {
		t.Skip("opened by Studio integration test")
	}
	backend, err := studioBackend()
	if err != nil {
		t.Fatal(err)
	}
	manager := browsermcp.New(secret.New(backend.root), new(App).mcpDispatch)
	if err = manager.Configure(true); err != nil {
		t.Fatal(err)
	}
	defer manager.Close()
	response, err := http.Post(manager.Status().Endpoint, "application/json", nil)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != 401 {
		t.Fatal("MCP accepted unauthenticated request")
	}
	fmt.Println("READY")
	scanner := bufio.NewScanner(os.Stdin)
	scanner.Buffer(make([]byte, 8192), 2000000)
	for scanner.Scan() {
		var request struct {
			Method string
			Args   []json.RawMessage
		}
		if err = json.Unmarshal(scanner.Bytes(), &request); err != nil {
			t.Fatal(err)
		}
		var value any
		var e error
		switch request.Method {
		case "GetSettings":
			value, e = backend.GetSettings()
		case "SaveSettings":
			var revision int
			var settings NavaSettings
			json.Unmarshal(request.Args[0], &revision)
			json.Unmarshal(request.Args[1], &settings)
			value, e = backend.SaveSettings(revision, settings)
		case "GetDraft":
			value, e = backend.GetDraft()
		case "SetAgentAllowed":
			var on bool
			json.Unmarshal(request.Args[0], &on)
			e = backend.SetAgentAllowed(on)
		case "AgentAllowed":
			value, e = backend.AgentAllowed()
		case "SaveDraft":
			var rev int
			var items []StudioItem
			json.Unmarshal(request.Args[0], &rev)
			json.Unmarshal(request.Args[1], &items)
			value, e = backend.SaveDraft(rev, items)
		case "SaveDocument":
			var rev int
			var items []StudioItem
			var menu []StudioMenuEntry
			var pages []StudioPage
			json.Unmarshal(request.Args[0], &rev)
			json.Unmarshal(request.Args[1], &items)
			json.Unmarshal(request.Args[2], &menu)
			if len(request.Args) > 3 {
				json.Unmarshal(request.Args[3], &pages)
			}
			value, e = backend.SaveDocument(rev, items, menu, pages)
		case "ImportLogo", "ImportImage", "ReadLogo":
			var data string
			json.Unmarshal(request.Args[0], &data)
			if request.Method == "ImportLogo" {
				value, e = backend.ImportLogo(data)
			} else if request.Method == "ImportImage" {
				value, e = backend.ImportImage(data)
			} else {
				value, e = backend.ReadLogo(data)
			}
		case "stop":
			return
		default:
			e = context.Canceled
		}
		result := map[string]any{"value": value}
		if e != nil {
			result["error"] = e.Error()
		}
		raw, _ := json.Marshal(result)
		fmt.Println(string(raw))
	}
}
