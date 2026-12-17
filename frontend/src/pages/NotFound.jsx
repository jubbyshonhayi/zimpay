import { Link } from 'react-router-dom';

function NotFound() {
  return (
    <section className="page-card not-found-page">
      <div className="page-header">
        <div>
          <p className="eyebrow">Page not found</p>
          <h1>This page does not exist</h1>
          <p className="page-description">
            The address may be incorrect, or the page may have moved.
          </p>
        </div>
      </div>
      <Link className="primary-button" to="/dashboard">
        Return to dashboard
      </Link>
    </section>
  );
}

export default NotFound;
