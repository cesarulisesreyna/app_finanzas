import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api-client';
import type {
  AccountDTO,
  CategoryDTO,
  DashboardDTO,
  DebtDTO,
  DebtDetailDTO,
  LedgerEventDTO,
  OccurrenceDTO,
  ProfileDTO,
  RecurringRuleDTO,
  ReportDTO,
  SavingsGoalDTO,
  TransactionsPageDTO,
} from '@shared/domain';

/**
 * Hooks de datos (TanStack Query). La caché vive solo en memoria y se
 * limpia al cerrar sesión; no se persisten datos financieros en el navegador.
 */

export const qk = {
  profile: ['profile'] as const,
  accounts: (all = false) => ['accounts', all] as const,
  categories: ['categories'] as const,
  dashboard: (params: string) => ['dashboard', params] as const,
  transactions: (params: string) => ['transactions', params] as const,
  debts: (all = false) => ['debts', all] as const,
  debt: (id: string) => ['debt', id] as const,
  rules: (all = false) => ['rules', all] as const,
  occurrences: (from: string, to: string) => ['occurrences', from, to] as const,
  goals: (all = false) => ['goals', all] as const,
  report: (params: string) => ['report', params] as const,
};

export function useProfile() {
  return useQuery({
    queryKey: qk.profile,
    queryFn: () => api.get<{ profile: ProfileDTO | null }>('/profile').then((r) => r.profile),
    staleTime: 60_000,
  });
}

export function useAccounts(includeArchived = false) {
  return useQuery({
    queryKey: qk.accounts(includeArchived),
    queryFn: () => api.get<{ items: AccountDTO[] }>(`/accounts${includeArchived ? '?includeArchived=1' : ''}`).then((r) => r.items),
  });
}

export function useCategories() {
  return useQuery({
    queryKey: qk.categories,
    queryFn: () => api.get<{ items: CategoryDTO[]; recentIds: string[] }>('/categories?includeArchived=1'),
    staleTime: 60_000,
  });
}

export function useDashboard(params: string) {
  return useQuery({
    queryKey: qk.dashboard(params),
    queryFn: () => api.get<DashboardDTO>(`/dashboard?${params}`),
  });
}

export function useTransactions(params: string) {
  return useInfiniteQuery({
    queryKey: qk.transactions(params),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api.get<TransactionsPageDTO>(`/transactions?${params}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useDebts(includeArchived = false) {
  return useQuery({
    queryKey: qk.debts(includeArchived),
    queryFn: () => api.get<{ items: DebtDTO[] }>(`/debts${includeArchived ? '?includeArchived=1' : ''}`).then((r) => r.items),
  });
}

export function useDebt(id: string) {
  return useQuery({
    queryKey: qk.debt(id),
    queryFn: () => api.get<{ debt: DebtDetailDTO }>(`/debts/${id}`).then((r) => r.debt),
  });
}

export function useRules(includeArchived = false) {
  return useQuery({
    queryKey: qk.rules(includeArchived),
    queryFn: () => api.get<{ items: RecurringRuleDTO[] }>(`/recurring${includeArchived ? '?includeArchived=1' : ''}`).then((r) => r.items),
  });
}

export function useOccurrences(from: string, to: string) {
  return useQuery({
    queryKey: qk.occurrences(from, to),
    queryFn: () => api.get<{ items: OccurrenceDTO[]; today: string }>(`/recurring/occurrences?from=${from}&to=${to}`),
  });
}

export function useGoals(includeArchived = false) {
  return useQuery({
    queryKey: qk.goals(includeArchived),
    queryFn: () => api.get<{ items: SavingsGoalDTO[] }>(`/savings/goals${includeArchived ? '?includeArchived=1' : ''}`).then((r) => r.items),
  });
}

export function useReport(params: string) {
  return useQuery({
    queryKey: qk.report(params),
    queryFn: () => api.get<ReportDTO>(`/reports?${params}`),
  });
}

/**
 * Mutación financiera: tras confirmación del servidor se invalidan todas las
 * consultas (saldos, dashboard, historial…) porque todo deriva del libro mayor.
 */
export function useFinanceMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    retry: false,
    onSuccess: async () => {
      await qc.invalidateQueries();
    },
  });
}

export type { LedgerEventDTO };
