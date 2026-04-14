import type React from 'react';
import { useState } from 'react';

export const CopyButton: React.FC<{ text: string }> = ({ text }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <button
      type="button"
      className="msg-copy-btn"
      onClick={handleCopy}
      title={copied ? 'Copiado!' : 'Copiar texto'}
    >
      {copied ? '\u2713' : '\u2398'}
    </button>
  );
};
