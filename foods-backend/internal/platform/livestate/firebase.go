package livestate

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"time"

	"golang.org/x/oauth2/google"
)

type Firebase struct {
	HTTP                      *http.Client
	Project, Identity, APIKey string
}

func NewFirebase(ctx context.Context, project, identity, key string) (*Firebase, error) {
	if project == "" || identity == "" || key == "" {
		return nil, errors.New("incomplete Firebase live configuration")
	}
	client, err := google.DefaultClient(ctx, "https://www.googleapis.com/auth/cloud-platform")
	if err != nil {
		return nil, errors.New("Firebase ADC unavailable")
	}
	client.Timeout = 15 * time.Second
	return &Firebase{client, project, identity, key}, nil
}
func formatVersion(v int64) string { return strconv.FormatInt(v, 10) }

type firebaseHTTPError struct {
	code   int
	status string
}

func (e *firebaseHTTPError) Error() string { return fmt.Sprintf("Firebase returned %d", e.code) }

func (f *Firebase) call(ctx context.Context, method, url string, body any, out any) error {
	data, err := json.Marshal(body)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, method, url, bytes.NewReader(data))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	response, err := f.HTTP.Do(req)
	if err != nil {
		return errors.New("Firebase request unavailable")
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		var body struct {
			Error struct{ Status string }
		}
		_ = json.NewDecoder(io.LimitReader(response.Body, 4096)).Decode(&body)
		return &firebaseHTTPError{response.StatusCode, body.Error.Status}
	}
	if out == nil {
		_, err = io.Copy(io.Discard, response.Body)
		return err
	}
	return json.NewDecoder(io.LimitReader(response.Body, 16*1024*1024)).Decode(out)
}
func (f *Firebase) documents() string {
	return "projects/" + f.Project + "/databases/(default)/documents"
}

func encodePayload(payload []byte) (string, string, error) {
	const limit = 768 * 1024
	if len(payload) <= limit {
		return string(payload), "json", nil
	}
	var buffer bytes.Buffer
	writer, err := gzip.NewWriterLevel(&buffer, gzip.BestSpeed)
	if err != nil {
		return "", "", err
	}
	if _, err = writer.Write(payload); err != nil {
		return "", "", err
	}
	if err = writer.Close(); err != nil {
		return "", "", err
	}
	encoded := base64.StdEncoding.EncodeToString(buffer.Bytes())
	if len(encoded) > limit {
		return "", "", errors.New("live payload exceeds compressed document limit")
	}
	return encoded, "gzip-base64", nil
}

func (f *Firebase) Bootstrap(ctx context.Context, uid string, scope map[string]string) (map[string]any, error) {
	now := time.Now().UTC()
	fields := map[string]any{"active": map[string]any{"booleanValue": true}, "expiresAt": map[string]any{"timestampValue": now.Add(6 * time.Minute).Format(time.RFC3339Nano)}}
	for k, v := range scope {
		fields[k] = map[string]string{"stringValue": v}
	}
	if err := f.call(ctx, "POST", "https://firestore.googleapis.com/v1/"+f.documents()+":commit", map[string]any{"writes": []any{
		map[string]any{"update": map[string]any{"name": f.documents() + "/liveAccess/" + uid, "fields": fields}},
	}}, nil); err != nil {
		return nil, err
	}
	encode := func(v any) string { data, _ := json.Marshal(v); return base64.RawURLEncoding.EncodeToString(data) }
	unsigned := encode(map[string]string{"alg": "RS256", "typ": "JWT"}) + "." + encode(map[string]any{
		"iss": f.Identity, "sub": f.Identity, "aud": "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
		"iat": now.Unix(), "exp": now.Add(time.Hour).Unix(), "uid": uid,
		"claims": scope,
	})
	var signed struct {
		SignedBlob string `json:"signedBlob"`
	}
	err := f.call(ctx, "POST", "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/"+f.Identity+":signBlob",
		map[string]string{"payload": base64.StdEncoding.EncodeToString([]byte(unsigned))}, &signed)
	if err != nil {
		return nil, err
	}
	signature, err := base64.StdEncoding.DecodeString(signed.SignedBlob)
	if err != nil {
		return nil, errors.New("invalid Firebase signature response")
	}
	return map[string]any{"transport": "firestore", "uid": uid, "token": unsigned + "." + base64.RawURLEncoding.EncodeToString(signature),
		"config": map[string]string{"apiKey": f.APIKey, "projectId": f.Project, "authDomain": f.Project + ".firebaseapp.com"}, "renewAfterMs": 240000}, nil
}

func (f *Firebase) Revoke(ctx context.Context, uid string) error {
	return f.call(ctx, "POST", "https://firestore.googleapis.com/v1/"+f.documents()+":commit", map[string]any{"writes": []any{
		map[string]any{"update": map[string]any{"name": f.documents() + "/liveAccess/" + uid, "fields": map[string]any{"active": map[string]any{"booleanValue": false}}}, "updateMask": map[string]any{"fieldPaths": []string{"active"}}},
	}}, nil)
}

// Publish compares persisted versions and uses update-time preconditions. A
// delayed task can never overwrite a document produced by a newer task.
func (f *Firebase) Publish(ctx context.Context, models []Model) error {
	err := f.publishOnce(ctx, models)
	if !publicationConflict(err) {
		return err
	}
	// Another task may have committed a newer value. Read versions again
	// before retrying, never turn a failed precondition into a blind write.
	err = f.publishOnce(ctx, models)
	if !publicationConflict(err) || len(models) < 2 {
		return err
	}
	mid := len(models) / 2
	left := f.Publish(ctx, models[:mid])
	return errors.Join(left, f.Publish(ctx, models[mid:]))
}

func publicationConflict(err error) bool {
	var remote *firebaseHTTPError
	if !errors.As(err, &remote) {
		return false
	}
	switch remote.status {
	case "ABORTED", "ALREADY_EXISTS", "FAILED_PRECONDITION":
		return true
	default:
		return false
	}
}

func (f *Firebase) publishOnce(ctx context.Context, models []Model) error {
	if len(models) == 0 {
		return nil
	}
	names := make([]string, 0, len(models))
	for _, m := range models {
		names = append(names, f.documents()+"/liveUsers/"+m.UID+"/queries/"+m.ID)
	}
	var snapshots []struct {
		Found struct {
			Name, UpdateTime string
			Fields           map[string]struct{ IntegerValue, StringValue string }
		} `json:"found"`
		Missing string `json:"missing"`
	}
	if err := f.call(ctx, "POST", "https://firestore.googleapis.com/v1/"+f.documents()+":batchGet", map[string]any{"documents": names, "mask": map[string]any{"fieldPaths": []string{"version"}}}, &snapshots); err != nil {
		return err
	}
	versions := map[string]int64{}
	updates := map[string]string{}
	for _, s := range snapshots {
		if s.Found.Name != "" {
			value := s.Found.Fields["version"].StringValue
			if value == "" {
				value = s.Found.Fields["version"].IntegerValue
			}
			versions[s.Found.Name], _ = strconv.ParseInt(value, 10, 64)
			updates[s.Found.Name] = s.Found.UpdateTime
		}
	}
	writes := []any{}
	for i, m := range models {
		name := names[i]
		if versions[name] >= m.Version {
			continue
		}
		topics := []any{}
		for _, t := range m.Topics {
			topics = append(topics, map[string]string{"stringValue": t})
		}
		payload, encoding, err := encodePayload(m.Payload)
		if err != nil {
			return err
		}
		fields := map[string]any{"version": map[string]string{"stringValue": formatVersion(m.Version)}, "status": map[string]string{"integerValue": strconv.Itoa(m.Status)},
			"source": map[string]string{"stringValue": m.Source}, "topics": map[string]any{"arrayValue": map[string]any{"values": topics}},
			"payload": map[string]string{"stringValue": payload}, "encoding": map[string]string{"stringValue": encoding}, "expiresAt": map[string]string{"timestampValue": time.Now().UTC().Add(24 * time.Hour).Format(time.RFC3339Nano)}}
		precondition := map[string]any{"exists": false}
		if update := updates[name]; update != "" {
			precondition = map[string]any{"updateTime": update}
		}
		writes = append(writes, map[string]any{"update": map[string]any{"name": name, "fields": fields}, "currentDocument": precondition})
	}
	if len(writes) == 0 {
		return nil
	}
	return f.call(ctx, "POST", "https://firestore.googleapis.com/v1/"+f.documents()+":commit", map[string]any{"writes": writes}, nil)
}
