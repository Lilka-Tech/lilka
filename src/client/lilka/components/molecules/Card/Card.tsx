import type React from 'react';
import './Card.css';

export interface CardProps {
  children: React.ReactNode;
  variant?: 'default' | 'outlined' | 'elevated';
  className?: string;
  onClick?: () => void;
}

export const Card: React.FC<CardProps> = ({
  children,
  variant = 'default',
  className = '',
  onClick,
}) => {
  const classNames = [
    'lilka-card',
    `card-var-${variant}`,
    onClick ? 'card-clickable' : '',
    className,
  ];

  return (
    <div className={classNames.filter(Boolean).join(' ')} onClick={onClick}>
      {children}
    </div>
  );
};
