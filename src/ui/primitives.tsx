import type { ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from 'react'

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}

/**
 * True for a click on a row itself: not on a control inside it, and not the
 * end of a drag that selected some of its words. Such a click keeps the row's
 * agents shown on the grid, the same as the row's agent count does.
 */
export function isRowClick(event: MouseEvent<HTMLElement>): boolean {
  if ((event.target as HTMLElement).closest('button, a, input, textarea, select, label')) return false
  return !window.getSelection()?.toString()
}

type ButtonVariant = 'primary' | 'secondary' | 'quiet'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: 'md' | 'sm'
  ref?: Ref<HTMLButtonElement>
}

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-ink text-page hover:bg-ink/85 active:bg-ink/75',
  secondary: 'border border-line-strong bg-surface text-ink hover:bg-sunken active:bg-line',
  quiet: 'text-ink-2 hover:bg-sunken hover:text-ink active:bg-line',
}

const BUTTON_SIZE = {
  md: 'h-10 px-3.5 sm:h-9',
  sm: 'h-9 px-2.5 text-[13px] sm:h-7 sm:px-2',
}

export function Button({ variant = 'secondary', size = 'md', className, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors select-none',
        'disabled:cursor-not-allowed disabled:opacity-50',
        BUTTON_VARIANT[variant],
        BUTTON_SIZE[size],
        className,
      )}
      {...props}
    />
  )
}

/** A small label that states a fact about a row, such as "Excluded". */
export function Tag({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'ask' | 'apply' | 'problem' }) {
  const tones = {
    plain: 'bg-same-soft text-same',
    ask: 'bg-ask-soft text-ask',
    apply: 'bg-apply-soft text-apply',
    problem: 'bg-problem-soft text-problem',
  }
  return (
    <span className={cx('inline-flex items-center gap-1 rounded px-1.5 text-[13px] leading-5 font-medium', tones[tone])}>
      {children}
    </span>
  )
}

/** The white panel most screens sit in. */
export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('card', className)}>{children}</div>
}

const ICONS = {
  warning: 'M8 2.6l5.8 10.2H2.2L8 2.6zM8 6.6v2.9M8 11.2v.1',
  arrowRight: 'M3 8h10M9.5 4.5L13 8l-3.5 3.5',
  arrowLeft: 'M13 8H3M6.5 4.5L3 8l3.5 3.5',
  undo: 'M4 6.5h5.2a3.2 3.2 0 0 1 0 6.4H6.5M4 6.5l2.8-2.8M4 6.5l2.8 2.8',
  upload: 'M8 10.5V3M5 5.8L8 3l3 2.8M3 13h10',
  download: 'M8 3v7.5M5 7.7l3 2.8 3-2.8M3 13h10',
  chevron: 'M4.5 6.2L8 9.8l3.5-3.6',
} as const

export type IconName = keyof typeof ICONS

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cx('shrink-0', className)}
    >
      <path d={ICONS[name]} />
    </svg>
  )
}
