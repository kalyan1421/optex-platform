/** The problem with one checkout field, right under it. */
export default function FieldMessage({ problem, field }) {
  if (problem?.field !== field) return null;
  return (
    <p role="alert" id="checkout-problem" className="m-0 text-[14px] font-medium text-red-700">
      {problem.text}
    </p>
  );
}

/** Marks a field for screen readers, and for the red border. */
export function fieldState(problem, field) {
  return {
    'aria-invalid': problem?.wrong.includes(field) || undefined,
    'aria-describedby': problem?.field === field ? 'checkout-problem' : undefined,
  };
}
