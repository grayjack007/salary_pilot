import type { AppRoute } from '../../core/types/domain';

export type CalculatorSubTab =
  | 'breakdown'
  | 'overtime'
  | 'attendance'
  | 'adjustments'
  | 'employer';

export interface RouteNavigationIntent {
  calcSubTab?: CalculatorSubTab;
  attendanceKind?: 'leave' | 'attendance';
  salarySection?: 'update' | 'history';
  nonce?: number;
}

export type QuickNavigateFn = (route: AppRoute, intent?: RouteNavigationIntent) => void;
