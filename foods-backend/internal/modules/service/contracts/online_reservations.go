package contracts

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

// Online reservations claim an available table and follow the location's confirmation policy.
type ReservationOptions struct {
	Country          string `json:"country"`
	OrganizationName string `json:"organizationName"`
	LocationName     string `json:"locationName"`
	LocationAddress  string `json:"locationAddress"`
	LocationPhone    string `json:"locationPhone"`
	Timezone         string `json:"timezone"`
	CurrentDate      string `json:"currentDate"`
	CurrencySymbol   string `json:"currencySymbol"`
	CurrencyDecimals int    `json:"currencyDecimals"`
	CurrencyPosition string `json:"currencyPosition"`
	DepositAmount    string `json:"depositAmount"`
	ToleranceMinutes int    `json:"toleranceMinutes"`
	AutoConfirm      bool   `json:"autoConfirm"`
	DurationMinutes  int    `json:"durationMinutes"`
}

type ReservationSlot struct {
	Date            string `json:"date"`
	Time            string `json:"time"`
	Guests          int    `json:"guests"`
	DurationMinutes int    `json:"durationMinutes,omitempty"`
}
type ReservationAvailability struct {
	Available       bool   `json:"available"`
	DurationMinutes int    `json:"durationMinutes"`
	EndDate         string `json:"endDate"`
	EndTime         string `json:"endTime"`
}

type ReservationRequest struct {
	ConversationID           string `json:"conversationId"`
	RequestID                string `json:"requestId"`
	CustomerName             string `json:"customerName"`
	CustomerPhone            string `json:"customerPhone"`
	Date                     string `json:"date"`
	Time                     string `json:"time"`
	Guests                   int    `json:"guests"`
	DurationMinutes          int    `json:"durationMinutes,omitempty"`
	Notes                    string `json:"notes"`
	ExpectedDepositAmount    string `json:"expectedDepositAmount"`
	ExpectedToleranceMinutes int    `json:"expectedToleranceMinutes"`
	ExpectedAutoConfirm      *bool  `json:"expectedAutoConfirm,omitempty"`
}

type ReservationReceipt struct {
	Country          string `json:"country"`
	OrganizationName string `json:"organizationName"`
	LocationName     string `json:"locationName"`
	LocationAddress  string `json:"locationAddress"`
	LocationPhone    string `json:"locationPhone"`
	CustomerPhone    string `json:"customerPhone"`
	EndDate          string `json:"endDate"`
	EndTime          string `json:"endTime"`
	DurationMinutes  int    `json:"durationMinutes"`
	TableName        string `json:"tableName"`
	TableZone        string `json:"tableZone"`
	Notes            string `json:"notes"`
	Timezone         string `json:"timezone"`
	CurrencySymbol   string `json:"currencySymbol"`
	CurrencyDecimals int    `json:"currencyDecimals"`
	CurrencyPosition string `json:"currencyPosition"`
	DepositStatus    string `json:"depositStatus"`
	CustomerName     string `json:"customerName"`
	Date             string `json:"date"`
	Time             string `json:"time"`
	Guests           int    `json:"guests"`
	Status           string `json:"status"`
	DepositAmount    string `json:"depositAmount"`
	ToleranceMinutes int    `json:"toleranceMinutes"`
}

type OnlineReservations interface {
	Options(context.Context, requestscope.Scope) (ReservationOptions, error)
	Availability(context.Context, requestscope.Scope, ReservationSlot) (ReservationAvailability, error)
	Request(context.Context, requestscope.Scope, ReservationRequest) (ReservationReceipt, error)
}
