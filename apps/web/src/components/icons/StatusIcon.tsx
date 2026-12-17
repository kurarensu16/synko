import type { TaskStatus } from '@synko/shared';

interface StatusIconProps {
  status: TaskStatus;
  size?: number;
}

export function StatusIcon({ status, size = 14 }: StatusIconProps) {
  switch (status) {
    case 'draft':
      return (
        <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-label="Agent Draft">
          <rect
            x="2"
            y="2"
            width="10"
            height="10"
            rx="2.5"
            stroke="#14B8A6"
            strokeWidth="1.4"
            strokeDasharray="2.2 1.8"
          />
          <circle cx="7" cy="7" r="1.6" fill="#14B8A6" />
        </svg>
      );
    case 'backlog':
      return (
        <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-label="Backlog">
          <circle
            cx="7"
            cy="7"
            r="5.25"
            stroke="#63656F"
            strokeWidth="1.4"
            strokeDasharray="2.2 2"
          />
        </svg>
      );
    case 'todo':
      return (
        <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-label="Todo">
          <circle cx="7" cy="7" r="5.25" stroke="#9A9CA5" strokeWidth="1.4" />
        </svg>
      );
    case 'in_progress':
      return (
        <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-label="In Progress">
          <circle cx="7" cy="7" r="5.25" stroke="#3B82F6" strokeWidth="1.4" />
          <path d="M7 1.75A5.25 5.25 0 0 1 7 12.25V1.75Z" fill="#3B82F6" />
        </svg>
      );
    case 'in_review':
      return (
        <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-label="In Review">
          <circle cx="7" cy="7" r="5.25" stroke="#D97706" strokeWidth="1.4" />
          <path d="M7 1.75A5.25 5.25 0 1 1 1.75 7H7V1.75Z" fill="#D97706" />
        </svg>
      );
    case 'done':
      return (
        <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-label="Done">
          <circle cx="7" cy="7" r="6" fill="#16A34A" />
          <path
            d="M4.3 7.1L6.1 8.9L9.8 5.2"
            stroke="#FFFFFF"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'cancelled':
      return (
        <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-label="Cancelled">
          <circle cx="7" cy="7" r="5.25" stroke="#52545E" strokeWidth="1.4" />
          <path d="M4.5 9.5L9.5 4.5" stroke="#52545E" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
  }
}
