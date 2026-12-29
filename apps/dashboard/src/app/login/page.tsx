import { Card } from '@gsc/ui';
import { after } from 'next/server';
import { wakeApi } from '@/lib/api';
import { getPrefs } from '@/lib/prefs';
import { safeNextPath } from '@/lib/session';
import { LoginForm } from './LoginForm';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { t } = await getPrefs();
  // Start waking the API while the user types the password.
  after(wakeApi);
  const { next } = await searchParams;
  return (
    <main className="mx-auto max-w-sm px-4 py-20">
      <Card>
        <h1 className="mb-6 font-display text-2xl">{t.login.title}</h1>
        <LoginForm next={safeNextPath(next)} label={t.login.password} submit={t.login.submit} />
      </Card>
    </main>
  );
}
