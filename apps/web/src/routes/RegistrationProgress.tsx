type RegistrationStep = 'details' | 'verify' | 'pay' | 'complete';

const steps: Array<{ id: Exclude<RegistrationStep, 'complete'>; label: string }> = [
  { id: 'details', label: 'Details' },
  { id: 'verify', label: 'Verify email' },
  { id: 'pay', label: 'Pay' },
];

export function RegistrationProgress({ current }: { current: RegistrationStep }) {
  const currentIndex = current === 'complete' ? steps.length : steps.findIndex((step) => step.id === current);
  return (
    <nav className="registration-progress" aria-label="Registration progress">
      <ol>
        {steps.map((step, index) => (
          <li key={step.id} aria-current={index === currentIndex ? 'step' : undefined} data-complete={index < currentIndex || current === 'complete' ? 'true' : undefined}>
            <span>{step.label}</span>
          </li>
        ))}
      </ol>
    </nav>
  );
}
