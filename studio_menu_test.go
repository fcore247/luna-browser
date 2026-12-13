package main

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/png"
	"testing"
)

func TestStudioMenuAndStylesPersist(t *testing.T) {
	s := &StudioBackend{t.TempDir()}
	draft, err := s.GetDraft()
	if err != nil {
		t.Fatal(err)
	}
	if len(draft.Menu) != 4 || draft.Menu[0].Label != "Start" {
		t.Fatalf("default menu: %+v", draft.Menu)
	}
	radius := 12
	items := append([]StudioItem{}, draft.Items...)
	items = append(items, StudioItem{ID: "nf", Kind: "app", Label: "Netflix", X: 10, Y: 10, W: 190, H: 110,
		Logo: "netflix", Color: "#112233", Color2: "#445566", Radius: &radius, Opacity: 80, Action: "app", Target: "netflix"})
	menu := []StudioMenuEntry{
		{ID: "a", Label: "Fernsehen", Icon: "tv", Children: []StudioMenuEntry{
			{ID: "a1", Label: "Das Erste", Action: "channel", Target: "Das Erste HD"},
			{ID: "a2", Label: "Netflix", Action: "app", Target: "netflix"},
		}},
		{ID: "b", Label: "Start", Action: "page", Target: "home"},
	}
	saved, err := s.SaveDocument(0, items, menu, nil)
	if err != nil {
		t.Fatal(err)
	}
	again, err := s.GetDraft()
	if err != nil || again.Revision != saved.Revision || len(again.Menu) != 2 || len(again.Menu[0].Children) != 2 {
		t.Fatalf("%+v %v", again, err)
	}
	// SaveDraft keeps the stored menu.
	next, err := s.SaveDraft(1, items)
	if err != nil || len(next.Menu) != 2 {
		t.Fatalf("%+v %v", next, err)
	}
}

func TestStudioRejectsInvalidMenuAndStyles(t *testing.T) {
	s := &StudioBackend{t.TempDir()}
	draft, _ := s.GetDraft()
	big := 99
	badItems := []StudioItem{
		{ID: "a", Kind: "text", Label: "x", X: 0, Y: 0, W: 100, H: 60, Color: "red"},
		{ID: "a", Kind: "text", Label: "x", X: 0, Y: 0, W: 100, H: 60, Radius: &big},
		{ID: "a", Kind: "text", Label: "x", X: 0, Y: 0, W: 100, H: 60, Opacity: 5},
		{ID: "a", Kind: "text", Label: "x", X: 0, Y: 0, W: 100, H: 60, Action: "page", Target: "nowhere"},
		{ID: "a", Kind: "text", Label: "x", X: 0, Y: 0, W: 100, H: 60, Action: "url", Target: "javascript:alert(1)"},
		{ID: "a", Kind: "text", Label: "x", X: 0, Y: 0, W: 100, H: 60, Image: "00"},
		{ID: "a", Kind: "image", Label: "x", X: 0, Y: 0, W: 100, H: 60},
		{ID: "a", Kind: "app", Label: "x", X: 0, Y: 0, W: 100, H: 60, Logo: "fakebrand"},
	}
	for i, item := range badItems {
		if _, err := s.SaveDraft(0, []StudioItem{item}); err == nil {
			t.Fatalf("item %d accepted", i)
		}
	}
	badMenus := [][]StudioMenuEntry{
		{},
		nil,
		{{ID: "a", Label: " ", Action: "page", Target: "home"}},
		{{ID: "a", Label: "A", Action: "page", Target: "home"}, {ID: "a", Label: "B", Action: "page", Target: "home"}},
		{{ID: "a", Label: "A"}},
		{{ID: "a", Label: "A", Icon: "bomb", Action: "page", Target: "home"}},
		{{ID: "a", Label: "A", Children: []StudioMenuEntry{{ID: "b", Label: "B", Action: "page", Target: "home", Children: []StudioMenuEntry{{ID: "c", Label: "C", Action: "page", Target: "home"}}}}}},
		{{ID: "a", Label: "A", Action: "app", Target: "not a package"}},
	}
	for i, menu := range badMenus {
		if _, err := s.SaveDocument(0, draft.Items, menu, nil); err == nil {
			t.Fatalf("menu %d accepted", i)
		}
	}
	many := make([]StudioMenuEntry, 9)
	for i := range many {
		many[i] = StudioMenuEntry{ID: string(rune('a' + i)), Label: "x", Action: "page", Target: "home"}
	}
	if _, err := s.SaveDocument(0, draft.Items, many, nil); err == nil {
		t.Fatal("nine menu entries accepted")
	}
}

func TestStudioImportImageAcceptsLargePicture(t *testing.T) {
	s := &StudioBackend{t.TempDir()}
	img := image.NewRGBA(image.Rect(0, 0, 1600, 900))
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	encoded := base64.StdEncoding.EncodeToString(buf.Bytes())
	if _, err := s.ImportLogo(encoded); err == nil {
		t.Fatal("logo limit not enforced")
	}
	id, err := s.ImportImage(encoded)
	if err != nil {
		t.Fatal(err)
	}
	item := StudioItem{ID: "p", Kind: "image", Label: "Foto", X: 0, Y: 0, W: 320, H: 180, Image: id}
	if _, err = s.SaveDraft(0, []StudioItem{item, searchTile()}); err != nil {
		t.Fatal(err)
	}
}
