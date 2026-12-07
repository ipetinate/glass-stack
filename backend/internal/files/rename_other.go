//go:build !darwin && !linux

package files

func renameNoReplace(int, string, int, string) error {
	return ErrUnsupported
}
