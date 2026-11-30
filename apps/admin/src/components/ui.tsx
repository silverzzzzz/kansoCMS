import {
  type ButtonHTMLAttributes,
  cloneElement,
  type ReactElement,
  type ReactNode,
  useId,
} from 'react'

export const inputClass =
  'mt-2 block w-full border border-neutral-300 bg-white px-3 py-2.5 text-base outline-none ' +
  'focus:border-neutral-950 focus:ring-1 focus:ring-neutral-950 disabled:bg-neutral-100 sm:text-sm'

const buttonVariants = {
  primary: 'border-neutral-950 bg-neutral-950 text-white hover:bg-neutral-800',
  secondary: 'border-neutral-300 bg-white text-neutral-800 hover:border-neutral-950',
  danger: 'border-red-700 bg-red-700 text-white hover:bg-red-800',
} as const

function buttonLook(variant: keyof typeof buttonVariants, size: 'small' | 'normal') {
  return `border font-medium outline-none transition-colors duration-150 motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-neutral-950 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${buttonVariants[variant]} ${size === 'small' ? 'px-2.5 py-1.5 text-xs' : 'px-4 py-2.5 text-sm'}`
}

/** Button look for elements that are not buttons, such as router links. */
export function buttonClass(
  variant: keyof typeof buttonVariants = 'primary',
  size: 'small' | 'normal' = 'normal',
) {
  return `inline-flex items-center justify-center ${buttonLook(variant, size)}`
}

export function Button({
  variant = 'primary',
  size = 'normal',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof buttonVariants
  size?: 'small' | 'normal'
}) {
  return <button className={`${buttonLook(variant, size)} ${className}`} {...props} />
}

export function Field({
  label,
  error,
  hint,
  counter,
  children,
}: {
  label: string
  error?: string
  hint?: string
  counter?: string
  children: ReactElement<{ id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }>
}) {
  const generated = useId()
  const id = children.props.id ?? generated
  const describedBy =
    [
      children.props['aria-describedby'],
      hint && `${id}-hint`,
      counter && `${id}-count`,
      error && `${id}-error`,
    ]
      .filter(Boolean)
      .join(' ') || undefined
  return (
    <div className="min-w-0 text-sm font-medium text-neutral-800">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, {
        id,
        'aria-describedby': describedBy,
        'aria-invalid': error ? true : children.props['aria-invalid'],
      })}
      {hint && (
        // neutral-600: fields also sit on the neutral-100 page background, where 500 is below 4.5:1.
        <span
          id={`${id}-hint`}
          className="mt-1 block text-xs font-normal leading-5 text-neutral-600"
        >
          {hint}
        </span>
      )}
      {counter && (
        <span
          id={`${id}-count`}
          className="mt-1 block text-right text-xs font-normal tabular-nums text-neutral-600"
        >
          {counter}
        </span>
      )}
      {error && (
        <span
          id={`${id}-error`}
          role="alert"
          className="mt-1 block text-xs font-normal text-red-700"
        >
          {error}
        </span>
      )}
    </div>
  )
}

const alertTones = {
  error: 'border-red-600 bg-red-50 text-red-800',
  success: 'border-green-700 bg-green-50 text-green-900',
  info: 'border-neutral-500 bg-neutral-50 text-neutral-800',
} as const

export function Alert({ tone, children }: { tone: keyof typeof alertTones; children: ReactNode }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`border-l-2 p-3 text-sm ${alertTones[tone]}`}
    >
      {children}
    </div>
  )
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-600">
      {children}
    </div>
  )
}
