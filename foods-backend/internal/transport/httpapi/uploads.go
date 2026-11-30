package httpapi

import (
	"io/fs"
	"net/http"
)

// uploadsFileSystem serves local product images without directory listings:
// opening a directory answers as missing, so /uploads/ and /uploads/products/
// return 404 while /uploads/products/<file> keeps working.
type uploadsFileSystem struct{ root http.FileSystem }

func (u uploadsFileSystem) Open(name string) (http.File, error) {
	f, err := u.root.Open(name)
	if err != nil {
		return nil, err
	}
	info, err := f.Stat()
	if err != nil {
		_ = f.Close()
		return nil, err
	}
	if info.IsDir() {
		_ = f.Close()
		return nil, fs.ErrNotExist
	}
	return f, nil
}

func uploadsHandler(directory string) http.Handler {
	files := http.FileServer(uploadsFileSystem{root: http.Dir(directory)})
	return http.StripPrefix("/uploads/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		files.ServeHTTP(w, r)
	}))
}
