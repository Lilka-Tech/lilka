import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { OPEN_INBOX_MODAL_EVENT } from '@/client/lilka/lib/events';

/** Legacy route: abre o modal flutuante e restaura a superfície anterior quando possível. */
export function InboxPage() {
  const navigate = useNavigate();

  useEffect(() => {
    window.dispatchEvent(new CustomEvent(OPEN_INBOX_MODAL_EVENT));
    if (window.history.length > 1) {
      navigate(-1);
      return;
    }
    navigate('/projects', { replace: true });
  }, [navigate]);

  return null;
}
