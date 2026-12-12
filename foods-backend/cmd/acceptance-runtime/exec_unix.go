//go:build !windows

package main

import (
	"os"
	"syscall"
)

func runCommand(path string, args []string) error { return syscall.Exec(path, args, os.Environ()) }
