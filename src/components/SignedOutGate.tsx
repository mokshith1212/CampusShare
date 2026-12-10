import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

interface SignedOutGateProps {
  eyebrow: string;
  title: string;
  description: string;
}

export function SignedOutGate({ eyebrow, title, description }: SignedOutGateProps) {
  const { demoUsers, switchDemoUser } = useAuth();
  const { notify } = useToast();

  return (
    <div className="container signed-out-wrap">
      <div className="signed-out-gate paper-panel">
        <span className="eyebrow eyebrow--forest">{eyebrow}</span>
        <h1 className="display-lg">{title}</h1>
        <p className="lead-copy">{description}</p>
        <div className="signed-out-gate__actions">
          <Link to="/auth" className="btn btn--primary">
            Sign in with .edu
          </Link>
          {demoUsers[0] && (
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() =>
                switchDemoUser(demoUsers[0].id).then(() => notify(`Signed in as ${demoUsers[0].name}`))
              }
            >
              Try as {demoUsers[0].name}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
