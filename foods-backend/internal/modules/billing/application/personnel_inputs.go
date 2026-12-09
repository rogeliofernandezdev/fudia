package application

import (
	"fmt"
	"github.com/foods-platform/foods-backend/internal/modules/billing/domain"
)

func personnelMovement(amount float64, description, category string) domain.CashMovementInput {
	return domain.CashMovementInput{MovementType: "expense", Amount: amount, Reason: description, CategoryID: category}
}
func personnelExpense(amount float64, description, category, method, date string) domain.ExpenseInput {
	return domain.ExpenseInput{CategoryID: category, Amount: fmt.Sprintf("%.2f", amount), Description: description, PaymentMethod: method, BusinessDate: date}
}
