import React from 'react';
import './SkeletonCard.css';

export function SkeletonCard({ variant = 'grid' }: { variant?: 'grid' | 'row' }) {
  if (variant === 'row') {
    return (
      <div className="skel-row" aria-hidden="true">
        <div className="skel-row__left">
          <div className="skel-circle" />
          <div className="skel-lines">
            <div className="skel-line skel-line--med" />
            <div className="skel-line skel-line--short" />
          </div>
        </div>
        <div className="skel-row__right">
          <div className="skel-line skel-line--short" />
          <div className="skel-line skel-line--wide" />
          <div className="skel-line skel-line--med" />
        </div>
      </div>
    );
  }

  return (
    <div className="skel-card" aria-hidden="true">
      <div className="skel-card__media" />
      <div className="skel-card__body">
        <div className="skel-line skel-line--short" />
        <div className="skel-line skel-line--wide" />
        <div className="skel-line skel-line--med" />
      </div>
    </div>
  );
}
