import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from './api';
import type {
  AccountDTO,
  CategoryDTO,
  DashboardDTO,
  DebtDTO,
  OccurrenceDTO,
  ProfileDTO,
  SavingsGoalDTO,
  TransactionsPageDTO,
} from '@/shared/domain';
import { addDays, todayInTimeZone } from '@/shared/dates';

export const useProfile = (enabled = true) =>
  useQuery({
    queryKey: ['profile'],
    queryFn: () => api.get<{ profile: ProfileDTO | null }>('/profile').then((r) => r.profile),
    enabled,
  });

export const useDashboard = () =>
  useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<DashboardDTO>('/dashboard?period=current') });

export const useAccounts = () =>
  useQuery({ queryKey: ['accounts'], queryFn: () => api.get<{ items: AccountDTO[] }>('/accounts').then((r) => r.items) });

export const useCategories = () =>
  useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get<{ items: CategoryDTO[]; recentIds: string[] }>('/categories?includeArchived=1'),
  });

export const useDebts = () =>
  useQuery({ queryKey: ['debts'], queryFn: () => api.get<{ items: DebtDTO[] }>('/debts').then((r) => r.items) });

export const useGoals = () =>
  useQuery({ queryKey: ['goals'], queryFn: () => api.get<{ items: SavingsGoalDTO[] }>('/savings/goals').then((r) => r.items) });

export function useToday(): string {
  const profile = useProfile();
  return todayInTimeZone(profile.data?.timeZone);
}

export function useOccurrences() {
  const today = useToday();
  return useQuery({
    queryKey: ['occurrences', today],
    queryFn: () =>
      api
        .get<{ items: OccurrenceDTO[] }>(`/recurring/occurrences?from=${addDays(today, -31)}&to=${addDays(today, 45)}`)
        .then((r) => r.items),
  });
}

export const useTransactions = () =>
  useInfiniteQuery({
    queryKey: ['transactions'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api.get<TransactionsPageDTO>(`/transactions?limit=40${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    getNextPageParam: (last) => last.nextCursor,
  });

export function useAction<TInput = void>(fn: (input: TInput) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, retry: false, onSuccess: () => qc.invalidateQueries() });
}
