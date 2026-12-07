/**
 * Metadata for a transactional route (audit F-18) — restated rather than
 * inherited, see `../addresses/layout.jsx`.
 */
export const metadata = {
  title: 'My Prescriptions — Optex Opticians',
  description: 'Prescriptions issued to you by Optex Opticians optometrists.',
  robots: { index: false, follow: true },
};

export default function Layout({ children }) {
  return children;
}
