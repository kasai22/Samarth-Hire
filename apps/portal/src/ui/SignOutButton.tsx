import { Icon } from './Icon';

/** Sign-out as a POST form (no GET logout links). Styled as a DS SideNav item. */
export function SignOutButton({ label }: { label: string }) {
  return (
    <form method="post" action="/logout">
      <button type="submit" className="sm-snav__item shell-nav-button">
        <Icon name="logout" />
        {label}
      </button>
    </form>
  );
}
