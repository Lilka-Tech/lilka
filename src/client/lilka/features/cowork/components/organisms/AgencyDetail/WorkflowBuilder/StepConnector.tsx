import type React from 'react';

export const StepConnector: React.FC = () => {
  return (
    <div className="flex items-center self-start mt-7 w-10 shrink-0">
      <div className="flex-1 h-0.5 bg-[rgba(148,163,184,0.5)]" />
      <div className="w-0 h-0 border-y-[5px] border-y-transparent border-l-[7px] border-l-[rgba(148,163,184,0.5)]" />
    </div>
  );
};
