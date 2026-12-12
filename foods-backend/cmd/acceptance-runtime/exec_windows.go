//go:build windows

package main

import "errors"

func runCommand(string, []string) error { return errors.New("acceptance cloud runtime requires Linux") }
