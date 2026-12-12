function toolBudgetViolation(toolCalls, budget, countTypes) {
  if (!Array.isArray(toolCalls)) return { violated: false, count: 0, budget: budget };
  const types = Array.isArray(countTypes) && countTypes.length ? countTypes : null;
  const count = toolCalls.filter((c) => !types || (c && types.includes(c.type))).length;
  // Fixed: use > instead of >= (exactly at budget is NOT a violation)
  return { violated: count > budget, count: count, budget: budget };
}
module.exports = { toolBudgetViolation: toolBudgetViolation };