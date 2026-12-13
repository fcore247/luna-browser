package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	bolt "go.etcd.io/bbolt"
)

func testTV(t *testing.T, handler http.HandlerFunc) *StudioBackend {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	s := &StudioBackend{t.TempDir()}
	if err := s.transact(func(b *bolt.Bucket) error {
		if err := b.Put([]byte("tv-address"), []byte(server.Listener.Addr().String())); err != nil {
			return err
		}
		return b.Put([]byte("tv-device"), []byte("test-device"))
	}); err != nil {
		t.Fatal(err)
	}
	return s
}

func TestStudioTVRejectsRedirectsAndUnseenRevisions(t *testing.T) {
	var calls, redirected atomic.Int32
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		redirected.Add(1)
	}))
	defer other.Close()
	s := testTV(t, func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		http.Redirect(w, r, other.URL, http.StatusTemporaryRedirect)
	})
	if _, err := s.PublishToTV(7, nil); err == nil || calls.Load() != 0 {
		t.Fatal("sent a different revision than the one the user approved")
	}
	if status, err := s.TVStatus(); err != nil || status.Reachable {
		t.Fatalf("unexpected status %v %v", status, err)
	}
	if _, err := s.PublishToTV(0, nil); err == nil || calls.Load() != 2 || redirected.Load() != 0 {
		t.Fatal("unexpected response or TV data left the paired host")
	}
}

func TestStudioTVPhotoConflict(t *testing.T) {
	// The editor stores a photo without a caption. Keep the local image intact
	// even when a different TV layout references the same image ID.
	var img bytes.Buffer
	if err := png.Encode(&img, image.NewRGBA(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	var reply atomic.Value
	s := testTV(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/luna/state" {
			t.Errorf("unexpected path %s", r.URL.Path)
		}
		json.NewEncoder(w).Encode(reply.Load())
	})
	id, err := s.ImportImage(base64.StdEncoding.EncodeToString(img.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	original, err := s.ReadLogo(id)
	if err != nil {
		t.Fatal(err)
	}
	photo := StudioItem{ID: "photo", Kind: "image", Image: id, W: 180, H: 156}
	local, err := s.SaveDraft(0, []StudioItem{photo, searchTile()})
	if err != nil {
		t.Fatal(err)
	}
	setLayout := func(item StudioItem) {
		reply.Store(map[string]any{
			"layout": tvLayout{Items: []StudioItem{item, searchTile()}, Menu: defaultMenu()},
			"images": map[string]string{item.Image: original, id: "invalid"},
		})
	}
	photo.X = 200
	setLayout(photo)
	got, err := s.SyncFromTV(false)
	if err != nil || !got.Dirty || got.Draft.Revision != local.Revision || got.Draft.Items[0].X != 0 {
		t.Fatal(got, err)
	}
	photo.Image = strings.Repeat("0", 64)
	setLayout(photo)
	if _, err := s.SyncFromTV(true); err == nil {
		t.Fatal("unverified image accepted")
	}
	if saved, err := s.ReadLogo(id); err != nil || saved != original {
		t.Fatal("local image changed")
	}
	if current, err := s.GetDraft(); err != nil || current.Revision != local.Revision {
		t.Fatal("draft changed")
	}
}

func TestStudioLibraryTileWithoutBrand(t *testing.T) {
	s := &StudioBackend{t.TempDir()}
	lib := StudioLibrary{ID: "films", Name: "Films", URL: "https://example.org/films.xml"}
	d, err := s.SaveLibraries(0, []StudioLibrary{lib})
	if err != nil {
		t.Fatal(err)
	}
	item := StudioItem{ID: "films-card", Label: lib.Name, Kind: "app", Action: "library", Target: lib.ID, W: 180, H: 156}
	if _, err = s.SaveDraft(d.Revision, []StudioItem{item, searchTile()}); err != nil {
		t.Fatal(err)
	}
}
