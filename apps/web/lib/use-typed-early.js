'use client';

import { startTransition, useLayoutEffect, useState } from 'react';

/**
 * Keeps what was typed, or filled in by a password manager, before the page's
 * scripts arrived. That text is in the box but not in the form's state, so the
 * first render afterwards wiped it: a name typed on a slow connection was gone
 * once the email was started.
 *
 * `fields` maps an element's id to the setter of its state.
 *
 * Answers whether the page can handle a press yet. Until then the form's submit
 * button must be disabled: the browser would send the form itself, which
 * reloads the page and loses everything typed, without a word.
 */
export function useTypedEarly(fields) {
  const [ready, setReady] = useState(false);
  // Read before anything else can render the boxes again; once. Kept in a
  // transition: an urgent update here, while another part of the page is still
  // waiting for its scripts, makes React build that part again from nothing,
  // and what was typed there is gone.
  useLayoutEffect(() => {
    for (const [id, keep] of Object.entries(fields)) {
      const box = document.getElementById(id);
      const typed = box?.type === 'checkbox' ? box.checked : box?.value;
      if (typed) startTransition(() => keep(typed));
    }
    startTransition(() => setReady(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ready;
}
