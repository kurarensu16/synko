import { createSystem, defaultConfig, defineConfig, defineRecipe } from '@chakra-ui/react';

const buttonRecipe = defineRecipe({
  base: {
    borderRadius: 'md',
    fontWeight: '500',
    fontSize: '13.5px',
    color: 'fg.default',
    transitionProperty: 'background-color, border-color, color',
    transitionDuration: '120ms',
    _disabled: {
      opacity: 0.45,
      cursor: 'not-allowed',
    },
  },
  variants: {
    variant: {
      solid: {
        bg: 'bg.surface.active',
        color: 'fg.default',
        _hover: { bg: 'bg.surface.hover' },
      },
      primary: {
        bg: 'accent.solid',
        color: '#FFFFFF',
        _hover: { bg: 'accent.hover' },
      },
      danger: {
        bg: 'danger.bg',
        color: 'danger.fg',
        borderWidth: '1px',
        borderColor: 'danger.border',
        _hover: { bg: 'priority.urgent', color: '#FFFFFF', borderColor: 'priority.urgent' },
      },
      outline: {
        bg: 'bg.surface',
        color: 'fg.default',
        borderWidth: '1px',
        borderColor: 'border.default',
        _hover: { bg: 'bg.surface.hover', borderColor: 'border.strong' },
      },
      ghost: {
        bg: 'transparent',
        color: 'fg.secondary',
        _hover: { bg: 'bg.surface.hover', color: 'fg.default' },
      },
    },
    size: {
      xs: { h: '30px', px: '10px', fontSize: '12.5px' },
      sm: { h: '36px', px: '14px', fontSize: '13.5px' },
      md: { h: '40px', px: '16px', fontSize: '14px' },
    },
  },
  defaultVariants: {
    variant: 'solid',
    size: 'sm',
  },
});

const inputRecipe = defineRecipe({
  base: {
    bg: 'bg.input',
    borderWidth: '1px',
    borderColor: 'border.default',
    borderRadius: 'md',
    fontSize: '14px',
    color: 'fg.default',
    _placeholder: { color: 'fg.muted' },
    _focusVisible: {
      borderColor: 'accent.solid',
      outline: '2px solid',
      outlineColor: 'accent.subtle',
      outlineOffset: '0px',
    },
  },
  variants: {
    size: {
      sm: { h: '36px', px: '12px' },
      md: { h: '40px', px: '14px' },
    },
  },
  defaultVariants: {
    size: 'sm',
  },
});

export const system = createSystem(
  defaultConfig,
  defineConfig({
    globalCss: {
      'html, body': {
        bg: 'bg.canvas',
        color: 'fg.default',
        fontFamily: 'body',
        fontSize: '14px',
        lineHeight: '22px',
        fontVariantNumeric: 'tabular-nums',
      },
      '*': {
        scrollbarWidth: 'thin',
        scrollbarColor: 'var(--chakra-colors-border-default) transparent',
      },
      '*::-webkit-scrollbar': {
        width: '6px',
        height: '6px',
      },
      '*::-webkit-scrollbar-track': {
        background: 'transparent',
      },
      '*::-webkit-scrollbar-thumb': {
        background: 'var(--chakra-colors-border-default)',
        borderRadius: '9999px',
      },
      '*::-webkit-scrollbar-thumb:hover': {
        background: 'var(--chakra-colors-border-strong)',
      },
    },
    theme: {
      recipes: {
        button: buttonRecipe,
        input: inputRecipe,
      },
      tokens: {
        fonts: {
          heading: { value: "'Geist', -apple-system, BlinkMacSystemFont, sans-serif" },
          body: { value: "'Geist', -apple-system, BlinkMacSystemFont, sans-serif" },
          mono: { value: "'Geist Mono', ui-monospace, SFMono-Regular, monospace" },
        },
        radii: {
          xs: { value: '3px' },
          sm: { value: '4px' },
          md: { value: '6px' },
          lg: { value: '8px' },
        },
      },
      semanticTokens: {
        colors: {
          // Layered Neutral Surfaces (Dark Graphite / Crisp Layered Light)
          'bg.canvas': { value: { _dark: '#0A0A0B', _light: '#FAFAFA' } },
          'bg.sidebar': { value: { _dark: '#0F1012', _light: '#F4F4F5' } },
          'bg.surface': { value: { _dark: '#141518', _light: '#FFFFFF' } },
          'bg.surface.hover': { value: { _dark: '#1B1D21', _light: '#ECEEF1' } },
          'bg.surface.active': { value: { _dark: '#22242A', _light: '#E2E5EA' } },
          'bg.input': { value: { _dark: '#111214', _light: '#FFFFFF' } },

          // Visible Hairline Borders
          'border.subtle': {
            value: { _dark: 'rgba(255, 255, 255, 0.08)', _light: 'rgba(9, 9, 11, 0.10)' },
          },
          'border.default': {
            value: { _dark: 'rgba(255, 255, 255, 0.13)', _light: 'rgba(9, 9, 11, 0.18)' },
          },
          'border.strong': {
            value: { _dark: 'rgba(255, 255, 255, 0.22)', _light: 'rgba(9, 9, 11, 0.30)' },
          },

          // High-Contrast Ink Hierarchy (WCAG AA+ in both Dark and Light)
          'fg.default': { value: { _dark: '#EDEDEF', _light: '#09090B' } },
          'fg.secondary': { value: { _dark: '#A1A4AE', _light: '#3F3F46' } },
          'fg.muted': { value: { _dark: '#71747F', _light: '#52525B' } },

          // Brand Accent (Crisp Cobalt)
          'accent.solid': { value: { _dark: '#3B82F6', _light: '#2563EB' } },
          'accent.hover': { value: { _dark: '#2563EB', _light: '#1D4ED8' } },
          'accent.subtle': {
            value: { _dark: 'rgba(59, 130, 246, 0.14)', _light: 'rgba(37, 99, 235, 0.10)' },
          },
          'accent.border': {
            value: { _dark: 'rgba(59, 130, 246, 0.32)', _light: 'rgba(37, 99, 235, 0.28)' },
          },

          // Semantic Alerts (Theme-Adaptive)
          'danger.fg': { value: { _dark: '#FCA5A5', _light: '#DC2626' } },
          'danger.bg': { value: { _dark: 'rgba(239, 68, 68, 0.14)', _light: 'rgba(220, 38, 38, 0.09)' } },
          'danger.border': { value: { _dark: 'rgba(239, 68, 68, 0.32)', _light: 'rgba(220, 38, 38, 0.28)' } },

          'warning.fg': { value: { _dark: '#FCD34D', _light: '#B45309' } },
          'warning.bg': { value: { _dark: 'rgba(217, 119, 6, 0.12)', _light: 'rgba(217, 119, 6, 0.10)' } },
          'warning.border': { value: { _dark: 'rgba(217, 119, 6, 0.32)', _light: 'rgba(180, 83, 9, 0.30)' } },

          'success.fg': { value: { _dark: '#86EFAC', _light: '#15803D' } },
          'success.bg': { value: { _dark: 'rgba(34, 197, 94, 0.14)', _light: 'rgba(22, 163, 74, 0.10)' } },
          'success.border': { value: { _dark: 'rgba(34, 197, 94, 0.30)', _light: 'rgba(22, 163, 74, 0.28)' } },

          // Semantic Status & Priority
          'status.backlog': { value: { _dark: '#71747F', _light: '#52525B' } },
          'status.todo': { value: { _dark: '#A1A4AE', _light: '#52525B' } },
          'status.inProgress': { value: { _dark: '#3B82F6', _light: '#2563EB' } },
          'status.inReview': { value: { _dark: '#D97706', _light: '#B45309' } },
          'status.done': { value: { _dark: '#22C55E', _light: '#16A34A' } },
          'status.cancelled': { value: '#71717A' },

          'priority.urgent': { value: { _dark: '#EF4444', _light: '#DC2626' } },
          'priority.high': { value: { _dark: '#F97316', _light: '#EA580C' } },
          'priority.medium': { value: { _dark: '#D97706', _light: '#B45309' } },
          'priority.low': { value: { _dark: '#71747F', _light: '#52525B' } },

          // GitHub & Agent Telemetry
          'pr.open': { value: { _dark: '#22C55E', _light: '#16A34A' } },
          'pr.merged': { value: { _dark: '#8B5CF6', _light: '#7C3AED' } },
          'pr.closed': { value: { _dark: '#EF4444', _light: '#DC2626' } },
          'agent.tint': { value: { _dark: '#2DD4BF', _light: '#0F766E' } },
          'agent.subtle': {
            value: { _dark: 'rgba(20, 184, 166, 0.12)', _light: 'rgba(15, 118, 110, 0.10)' },
          },
          'agent.border': {
            value: { _dark: 'rgba(20, 184, 166, 0.28)', _light: 'rgba(15, 118, 110, 0.28)' },
          },
        },
        shadows: {
          popover: {
            value: {
              _dark: '0 8px 24px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.13)',
              _light: '0 10px 28px rgba(9, 9, 11, 0.12), 0 0 0 1px rgba(9, 9, 11, 0.12)',
            },
          },
        },
      },
    },
  }),
);
