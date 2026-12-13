package main

import (
	"bytes"
	"encoding/json"
	"errors"

	bolt "go.etcd.io/bbolt"
)

// NavaSettings version 1 applies to the local 1280 × 720 Studio canvas.
// Settings and layout drafts have independent revisions.
type NavaSettings struct {
	Version       int    `json:"version"`
	Revision      int    `json:"revision"`
	Accent        string `json:"accent"`
	LabelSize     int    `json:"labelSize"`
	BackgroundDim int    `json:"backgroundDim"`
	Snap          int    `json:"snap"`
	KeyboardStep  int    `json:"keyboardStep"`
	ReduceMotion  bool   `json:"reduceMotion"`
	ShowGuides    bool   `json:"showGuides"`
}

func defaultNavaSettings() NavaSettings {
	return NavaSettings{Version: 1, Accent: "lavender", LabelSize: 28, KeyboardStep: 1}
}

func validateNavaSettings(settings NavaSettings) error {
	if settings.Version != 1 {
		return errors.New("Nava-Einstellungsversion wird von dieser Luna-Version nicht unterstützt")
	}
	switch settings.Accent {
	case "lavender", "mint", "blue":
	default:
		return errors.New("Ungültige Nava-Akzentfarbe")
	}
	switch settings.LabelSize {
	case 24, 28, 32:
	default:
		return errors.New("Beschriftungsgröße muss 24, 28 oder 32 sein")
	}
	if settings.BackgroundDim < 0 || settings.BackgroundDim > 40 {
		return errors.New("Hintergrundabdunklung muss zwischen 0 und 40 liegen")
	}
	switch settings.Snap {
	case 0, 8, 16:
	default:
		return errors.New("Rasterabstand muss 0, 8 oder 16 sein")
	}
	switch settings.KeyboardStep {
	case 1, 8, 16:
	default:
		return errors.New("Tastaturschritt muss 1, 8 oder 16 sein")
	}
	return nil
}

func readNavaSettings(bucket *bolt.Bucket) (NavaSettings, error) {
	settings := defaultNavaSettings()
	if raw := bucket.Get([]byte("nava-settings")); raw != nil {
		if err := json.Unmarshal(raw, &settings); err != nil {
			return settings, err
		}
	}
	if settings.Revision < 0 || settings.Revision > studioMaxRevision {
		return settings, errors.New("Ungültige Nava-Einstellungsrevision")
	}
	return settings, validateNavaSettings(settings)
}

func (s *StudioBackend) GetSettings() (NavaSettings, error) {
	var settings NavaSettings
	err := s.transact(func(bucket *bolt.Bucket) error {
		var err error
		settings, err = readNavaSettings(bucket)
		return err
	})
	return settings, err
}

func (s *StudioBackend) applySettings(revision int, settings NavaSettings, agent bool) (NavaSettings, error) {
	var result NavaSettings
	err := s.transact(func(bucket *bolt.Bucket) error {
		if agent && !bytes.Equal(bucket.Get([]byte("allow-agent")), []byte{1}) {
			return errors.New("Studio-Schreibzugriff ist ausgeschaltet")
		}
		current, err := readNavaSettings(bucket)
		if err != nil {
			return err
		}
		if revision != current.Revision {
			return errors.New("Nava-Einstellungsrevision veraltet. Einstellungen erneut lesen.")
		}
		if revision >= studioMaxRevision {
			return errors.New("Nava-Einstellungsrevision kann nicht weiter erhöht werden")
		}
		if err = validateNavaSettings(settings); err != nil {
			return err
		}
		settings.Revision = revision + 1
		raw, err := json.Marshal(settings)
		if err != nil {
			return err
		}
		if err = bucket.Put([]byte("nava-settings"), raw); err != nil {
			return err
		}
		result = settings
		return nil
	})
	return result, err
}

func (s *StudioBackend) SaveSettings(revision int, settings NavaSettings) (NavaSettings, error) {
	return s.applySettings(revision, settings, false)
}
