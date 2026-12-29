import type { BudgetLine, DealAssessment, DiligenceCheck, SubcontractorQuote } from "@/db/schema";

export function money(n: number) { return `$${Math.round(n).toLocaleString()}`; }

export function computeDeal(input: {
  lines: BudgetLine[];
  quotes: SubcontractorQuote[];
  assessment: DealAssessment | null;
  diligence: DiligenceCheck[];
}) {
  const direct = input.lines.reduce((s, l) => s + l.amount, 0);
  const selectedQuotes = input.quotes.filter((q) => q.status === "selected");
  const quotedSubCost = selectedQuotes.reduce((s, q) => s + q.amount, 0);
  const replaced = new Set(selectedQuotes.map(q => q.subcontractorId));
  const existingSubLines = input.lines.filter((l) => l.kind === "subcontractor").reduce((s, l) => s + l.amount, 0);
  const subCost = quotedSubCost + input.lines.filter(l => l.kind === "subcontractor" && (!l.subcontractorId || !replaced.has(l.subcontractorId))).reduce((sum,l) => sum+l.amount,0);
  const baseCost = direct - existingSubLines + subCost;
  const contingency = Math.round(baseCost * ((input.assessment?.contingencyBps ?? 500) / 10_000));
  const costWithRisk = baseCost + contingency;
  const profitBps = input.assessment?.targetProfitBps ?? 1500;
  const proposedPrice = profitBps >= 10_000 ? 0 : Math.round(costWithRisk / (1 - profitBps / 10_000));
  const profit = proposedPrice - costWithRisk;
  const subShareBps = proposedPrice ? Math.round((subCost / proposedPrice) * 10_000) : 0;
  const failedChecks = input.diligence.filter((c) => c.status === "fail");
  const pendingChecks = input.diligence.filter((c) => c.status === "pending" || c.status === "expires");
  const paymentGap = Math.max(0, (input.assessment?.governmentPaymentDays ?? 30) - (input.assessment?.subcontractorPaymentDays ?? 30));
  const workingCapitalNeed = paymentGap > 0 ? subCost : Math.round(subCost * 0.25);
  const capitalGap = Math.max(0, workingCapitalNeed - (input.assessment?.workingCapitalAvailable ?? 0));
  return { direct, baseCost, contingency, costWithRisk, proposedPrice, profit, subCost, subShareBps, failedChecks, pendingChecks, paymentGap, workingCapitalNeed, capitalGap };
}

export function subcontractingLimitBps(category: string) {
  if (category === "general_construction") return 8500;
  if (category === "special_trade_construction") return 7500;
  return 5000;
}
