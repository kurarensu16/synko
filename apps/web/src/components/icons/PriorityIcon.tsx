import type { TaskPriority } from '@synko/shared';

interface PriorityIconProps {
  priority: TaskPriority;
  size?: number;
}

export function PriorityIcon({ priority, size = 14 }: PriorityIconProps) {
  if (priority === 'urgent') {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-label="Urgent">
        <rect x="1.5" y="1.5" width="11" height="11" rx="2.5" fill="#DC2626" />
        <path d="M7 4V7.5" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="7" cy="10" r="0.85" fill="#FFFFFF" />
      </svg>
    );
  }

  const activeBars = priority === 'high' ? 3 : priority === 'medium' ? 2 : 1;
  const activeColor =
    priority === 'high' ? '#F97316' : priority === 'medium' ? '#D97706' : '#63656F';
  const mutedColor = 'var(--chakra-colors-border-default)';

  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-label={priority}>
      <rect x="2" y="8.5" width="2.2" height="3.5" rx="0.6" fill={activeColor} />
      <rect
        x="5.9"
        y="5.5"
        width="2.2"
        height="6.5"
        rx="0.6"
        fill={activeBars >= 2 ? activeColor : mutedColor}
      />
      <rect
        x="9.8"
        y="2.5"
        width="2.2"
        height="9.5"
        rx="0.6"
        fill={activeBars >= 3 ? activeColor : mutedColor}
      />
    </svg>
  );
}
