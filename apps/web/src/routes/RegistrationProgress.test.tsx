import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { RegistrationProgress } from './RegistrationProgress';

afterEach(cleanup);

describe('RegistrationProgress', () => {
  it('shows the remaining registration stages and current stage', () => {
    render(<RegistrationProgress current="verify" />);
    const progress = screen.getByRole('navigation', { name: 'Registration progress' });
    expect(progress).toHaveTextContent('Details');
    expect(progress).toHaveTextContent('Verify email');
    expect(progress).toHaveTextContent('Pay');
    expect(screen.getByText('Verify email').closest('li')).toHaveAttribute('aria-current', 'step');
  });

  it('marks every stage complete after payment', () => {
    render(<RegistrationProgress current="complete" />);
    expect(screen.getAllByRole('listitem').every((item) => item.getAttribute('data-complete') === 'true')).toBe(true);
  });
});
