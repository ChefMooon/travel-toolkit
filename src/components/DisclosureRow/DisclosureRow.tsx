import { useId } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown, Info } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import Tooltip from '@/components/Tooltip';

export interface DisclosureRowProps {
  /** Visible heading text; also the toggle button's accessible name. */
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Heading level of the title. Defaults to 3. */
  headingLevel?: 2 | 3 | 4;
  /** Optional leading icon (size 14, aria-hidden). */
  icon?: LucideIcon;
  /** Tooltip text; also the aria-label of the info button. */
  info?: string;
  /** Right-aligned summary, rendered outside the toggle button. */
  status?: ReactNode;
  /** Right-aligned controls, rendered only while effectively open. */
  actions?: ReactNode;
  /** Forces the row open; the toggle becomes a no-op and never calls onOpenChange. */
  lockOpen?: boolean;
  /** Disables the toggle button so it cannot be activated; the open state is unchanged. */
  disabled?: boolean;
  /** Accessible name for the toggle when the visible `title` alone is ambiguous; it should contain `title`. */
  toggleLabel?: string;
  /** Appended to the root element's class list. */
  className?: string;
  'data-testid'?: string;
  /** Body content; always mounted so drafts and state survive collapse. */
  children: ReactNode;
}

/**
 * Shared collapsible header row with an animated body.
 *
 * Props: `title`, `open`/`onOpenChange` (controlled), optional `headingLevel`,
 * `icon`, `info` (tooltip), `status`, `actions`, `lockOpen`, `className`.
 *
 * `status` goes OUTSIDE the button and is linked via `aria-describedby`, so the
 * button's accessible name always equals `title`.
 *
 * The component is controlled: persist state with `useDisclosure(id, defaultOpen)`
 * from '@/store/disclosureStore'.
 *
 * `disabled` disables the toggle button; `toggleLabel` replaces its accessible name.
 *
 * `lockOpen` forces the row open: the body is shown, the toggle is a no-op and
 * `onOpenChange` is never called. `actions` render only while effectively open.
 *
 * The body stays mounted when collapsed (hidden with `aria-hidden` and `inert`).
 *
 * @example
 * const [open, setOpen] = useDisclosure('extra-currencies', false);
 * <DisclosureRow title="Extra currencies" open={open} onOpenChange={setOpen} status="2 added">
 *   <CurrencyList />
 * </DisclosureRow>
 */
export default function DisclosureRow({
  title,
  open: openProp,
  onOpenChange,
  headingLevel = 3,
  icon: Icon,
  info,
  status,
  actions,
  lockOpen = false,
  disabled = false,
  toggleLabel,
  className,
  'data-testid': testId,
  children,
}: DisclosureRowProps) {
  const headingId = useId();
  const bodyId = useId();
  const statusId = useId();
  const open = openProp || lockOpen;
  const Heading = `h${headingLevel}` as 'h2' | 'h3' | 'h4';
  const hasStatus = status !== undefined && status !== null && status !== false;
  const rootClass = `disclosure${open ? ' is-open' : ''}${className ? ` ${className}` : ''}`;

  return (
    <section className={rootClass} aria-labelledby={headingId} data-testid={testId}>
      <div className="disclosure-head">
        <Heading id={headingId} className="disclosure-title">
          <button
            type="button"
            className="disclosure-toggle"
            aria-expanded={open}
            aria-controls={bodyId}
            aria-label={toggleLabel}
            disabled={disabled}
            aria-describedby={hasStatus ? statusId : undefined}
            onClick={() => { if (!lockOpen) onOpenChange(!open); }}
          >
            <ChevronDown className="disclosure-chevron" size={16} aria-hidden="true" />
            {Icon && <Icon className="disclosure-icon" size={14} aria-hidden="true" />}
            <span className="disclosure-label">{title}</span>
          </button>
        </Heading>
        {info && (
          <Tooltip content={info} showOnClick>
            <button type="button" className="disclosure-info" aria-label={info}>
              <Info size={14} aria-hidden="true" />
            </button>
          </Tooltip>
        )}
        {hasStatus && <span id={statusId} className="disclosure-status">{status}</span>}
        {open && actions && <div className="disclosure-actions">{actions}</div>}
      </div>
      <div
        id={bodyId}
        className={`disclosure-body${open ? ' is-open' : ''}`}
        aria-hidden={!open}
        inert={!open}
      >
        <div className="disclosure-body-clip">
          <div className="disclosure-body-inner">{children}</div>
        </div>
      </div>
    </section>
  );
}
