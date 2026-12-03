import { redirect } from 'next/navigation';

// App host root → employer dashboard (which sends signed-out visitors to /login).
export default function Home() {
  redirect('/dashboard');
}
