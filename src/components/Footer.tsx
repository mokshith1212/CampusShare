import React from 'react';
import { Link } from 'react-router-dom';
import './Footer.css';

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="container site-footer__grid">
        <div className="site-footer__brand">
          <div className="site-footer__title">CampusShare · SIT</div>
          <p className="site-footer__copy">
            Student-to-student resource lending and peer learning built for Srinivas Institute of Technology (SIT),
            Valachil, Mangaluru, Karnataka. Meet between classes, borrow what you need, and return it ready for the next
            batch.
          </p>
        </div>

        <div className="site-footer__col">
          <div className="site-footer__heading">Browse</div>
          <Link to="/browse">Explore all</Link>
          <Link to="/resources">Resource lending</Link>
          <Link to="/skills">Skill exchange</Link>
          <Link to="/post">Post a listing</Link>
        </div>

        <div className="site-footer__col">
          <div className="site-footer__heading">Your Account</div>
          <Link to="/dashboard">Workspace</Link>
          <Link to="/exchanges">My exchanges</Link>
          <Link to="/messages">Messages</Link>
          <Link to="/settings">Settings</Link>
        </div>

        <div className="site-footer__col">
          <div className="site-footer__heading">SIT Valachil Pickup Spots</div>
          <span>SIT Central Library · Reading Room</span>
          <span>CSE Block · 2nd Floor Lab</span>
          <span>ECE &amp; Makerspace Lab</span>
          <span>Main Academic Block · Atrium</span>
        </div>
      </div>

      <div className="container site-footer__bottom">
        <span>CampusShare · Srinivas Institute of Technology, Valachil, Mangaluru</span>
        <span>Verified campus community · Zero rental fees</span>
      </div>
    </footer>
  );
}
