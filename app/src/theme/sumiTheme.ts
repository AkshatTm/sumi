import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';

export const sumiTheme = defineTheme({
  name: 'sumi-atelier',
  extends: neutralTheme,
  motion: {
    tempo: 1,
    character: 'crisp',
  },
  typography: {
    scale: { base: 13, ratio: 1.2 },
    body: {
      family: '"Inter Variable"',
      fallbacks: '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
    },
    heading: {
      family: '"Inter Variable"',
      fallbacks: '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
      weights: { 3: 'semibold', 4: 'semibold' },
    },
    code: {
      family: '"Cascadia Code"',
      fallbacks: '"JetBrains Mono", "Cascadia Mono", Consolas, monospace',
    },
  },
  tokens: {
    '--color-accent': ['#9D86F0', '#9D86F0'],
    '--color-accent-muted': [
      'rgba(157, 134, 240, 0.22)',
      'rgba(157, 134, 240, 0.22)',
    ],
    '--color-on-accent': ['#0F1013', '#0F1013'],
    '--color-background-body': ['#0F1013', '#0F1013'],
    '--color-background-surface': ['#1B1D22', '#1B1D22'],
    '--color-background-card': ['#22252C', '#22252C'],
    '--color-background-popover': ['#22252C', '#22252C'],
    '--color-background-muted': ['#16181D', '#16181D'],
    '--color-text-primary': ['#ECEAE4', '#ECEAE4'],
    '--color-text-secondary': ['#A4A7B2', '#A4A7B2'],
    '--color-text-disabled': ['#6F7380', '#6F7380'],
    '--color-text-accent': ['#B7A4F7', '#B7A4F7'],
    '--color-border': ['#262932', '#262932'],
    '--color-border-emphasized': ['#343846', '#343846'],
    '--color-border-control': ['#343846', '#343846'],
    '--color-overlay': ['rgba(15, 16, 19, 0.72)', 'rgba(15, 16, 19, 0.72)'],
    '--color-overlay-hover': [
      'rgba(255, 255, 255, 0.06)',
      'rgba(255, 255, 255, 0.06)',
    ],
    '--color-overlay-pressed': [
      'rgba(255, 255, 255, 0.1)',
      'rgba(255, 255, 255, 0.1)',
    ],
  },
});
