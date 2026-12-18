/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Plane } from 'lucide-react';
import DisclosureRow from '@/components/DisclosureRow';

function setup(props: Partial<React.ComponentProps<typeof DisclosureRow>> = {}) {
  const onOpenChange = vi.fn();
  render(
    <DisclosureRow title="Route" open={false} onOpenChange={onOpenChange} {...props}>
      <p>Body content</p>
    </DisclosureRow>
  );
  return { onOpenChange };
}

describe('DisclosureRow', () => {
  it('reflects open in aria-expanded and calls onOpenChange on click', () => {
    const { onOpenChange } = setup();
    const toggle = screen.getByRole('button', { name: 'Route' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(onOpenChange).toHaveBeenCalledWith(true);
  });

  it('calls onOpenChange(false) when open', () => {
    const { onOpenChange } = setup({ open: true });
    const toggle = screen.getByRole('button', { name: 'Route' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('links aria-controls to a body whose aria-hidden and inert follow open', () => {
    setup();
    const toggle = screen.getByRole('button', { name: 'Route' });
    const body = document.getElementById(toggle.getAttribute('aria-controls')!);
    expect(body).toHaveAttribute('aria-hidden', 'true');
    expect(body).toHaveAttribute('inert');
  });

  it('shows the body as available when open', () => {
    setup({ open: true });
    const toggle = screen.getByRole('button', { name: 'Route' });
    const body = document.getElementById(toggle.getAttribute('aria-controls')!);
    expect(body).toHaveAttribute('aria-hidden', 'false');
    expect(body).not.toHaveAttribute('inert');
    expect(body).toHaveClass('is-open');
  });

  it('renders heading level 3 by default and honours headingLevel', () => {
    const { unmount } = render(
      <DisclosureRow title="A" open onOpenChange={() => {}}>x</DisclosureRow>
    );
    expect(screen.getByRole('heading', { name: 'A', level: 3 })).toBeInTheDocument();
    unmount();
    render(
      <DisclosureRow title="B" open onOpenChange={() => {}} headingLevel={2}>x</DisclosureRow>
    );
    expect(screen.getByRole('heading', { name: 'B', level: 2 })).toBeInTheDocument();
  });

  it('keeps the accessible name when status is present and describes by it', () => {
    setup({ status: '3 stops' });
    const toggle = screen.getByRole('button', { name: 'Route' });
    const status = screen.getByText('3 stops');
    expect(status).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-describedby', status.id);
    expect(toggle).not.toContainElement(status);
  });

  it('omits aria-describedby without status', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Route' })).not.toHaveAttribute('aria-describedby');
  });

  it('renders an info button with a click tooltip', () => {
    setup({ info: 'More detail' });
    const info = screen.getByRole('button', { name: 'More detail' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    fireEvent.click(info);
    expect(screen.getByRole('tooltip')).toHaveTextContent('More detail');
  });

  it('renders actions only when open', () => {
    const { unmount } = render(
      <DisclosureRow title="A" open={false} onOpenChange={() => {}} actions={<button type="button">Act</button>}>
        x
      </DisclosureRow>
    );
    expect(screen.queryByRole('button', { name: 'Act' })).not.toBeInTheDocument();
    unmount();
    render(
      <DisclosureRow title="A" open onOpenChange={() => {}} actions={<button type="button">Act</button>}>
        x
      </DisclosureRow>
    );
    expect(screen.getByRole('button', { name: 'Act' })).toBeInTheDocument();
  });

  it('lockOpen forces the body open and ignores clicks', () => {
    const { onOpenChange } = setup({ lockOpen: true, actions: <span>Acts</span> });
    const toggle = screen.getByRole('button', { name: 'Route' });
    const body = document.getElementById(toggle.getAttribute('aria-controls')!);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(body).toHaveAttribute('aria-hidden', 'false');
    expect(screen.getByText('Acts')).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('disabled blocks activation without changing the open state', () => {
    const { onOpenChange } = setup({ open: true, disabled: true });
    const toggle = screen.getByRole('button', { name: 'Route' });
    expect(toggle).toBeDisabled();
    fireEvent.click(toggle);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('is enabled by default', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Route' })).toBeEnabled();
  });

  it('toggleLabel sets the accessible name while the visible title stays', () => {
    setup({ toggleLabel: 'Route for Trip A' });
    const toggle = screen.getByRole('button', { name: 'Route for Trip A' });
    expect(toggle).toHaveTextContent('Route');
    expect(screen.getByRole('heading', { name: 'Route' })).toBeInTheDocument();
  });

  it('keeps children mounted when closed', () => {
    setup();
    expect(screen.getByText('Body content')).toBeInTheDocument();
  });

  it('renders the icon aria-hidden and applies className and test id', () => {
    setup({ icon: Plane, className: 'cb', 'data-testid': 'row' });
    const toggle = screen.getByRole('button', { name: 'Route' });
    expect(toggle.querySelector('.disclosure-icon')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('row')).toHaveClass('disclosure', 'cb');
  });
});
