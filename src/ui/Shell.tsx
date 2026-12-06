import { href, useRoute, type Route } from './router';
import { useObservable, useSession } from './hooks';
import { Icon, type IconName } from './icons';
import { cx } from './kit';
import { ChatListScreen } from './chat/ChatListScreen';
import { ChatScreen } from './chat/ChatScreen';
import { ModelsScreen } from './models/ModelsScreen';
import { HFRepoScreen } from './models/HFRepoScreen';
import { SettingsScreen } from './settings/SettingsScreen';
import { ServersScreen } from './settings/ServersScreen';
import { PalsScreen } from './settings/PalsScreen';
import { BenchmarkScreen } from './settings/BenchmarkScreen';
import { PrivacyScreen } from './settings/PrivacyScreen';
import { AboutScreen } from './settings/AboutScreen';

type Tab = 'chats' | 'models' | 'settings';

function tabOf(r: Route): Tab {
  if (r.name === 'chats' || r.name === 'chat') return 'chats';
  if (r.name === 'models' || r.name === 'hfRepo') return 'models';
  return 'settings';
}

const TABS: { tab: Tab; label: string; icon: IconName; route: Route }[] = [
  { tab: 'chats', label: 'Chats', icon: 'chat', route: { name: 'chats' } },
  { tab: 'models', label: 'Models', icon: 'cpu', route: { name: 'models', tab: 'downloaded' } },
  { tab: 'settings', label: 'Settings', icon: 'settings', route: { name: 'settings' } },
];

function Screen({ route }: { route: Route }) {
  switch (route.name) {
    case 'chats': return <ChatListScreen />;
    case 'chat': return <ChatScreen key={route.id} id={route.id} />;
    case 'models': return <ModelsScreen tab={route.tab} />;
    case 'hfRepo': return <HFRepoScreen repo={route.repo} />;
    case 'settings': return <SettingsScreen />;
    case 'servers': return <ServersScreen />;
    case 'pals': return <PalsScreen />;
    case 'benchmark': return <BenchmarkScreen />;
    case 'privacy': return <PrivacyScreen />;
    case 'about': return <AboutScreen />;
  }
}

export function Shell() {
  const route = useRoute();
  const session = useSession();
  const { displayName } = useObservable(session.settings);
  const active = tabOf(route);
  const inChat = route.name === 'chat';

  return (
    <div className="shell">
      <nav className="shell-nav" aria-label="Main">
        <div className="nav-brand">
          <div className="lock-mark" style={{ width: 32, height: 32, borderRadius: 10 }}><Icon name="shield" size={18} /></div>
          <span>Homeroom</span>
        </div>
        <div className="nav-links">
          {TABS.map((t) => (
            <a key={t.tab} className="nav-link" href={href(t.route)} aria-current={active === t.tab ? 'page' : undefined}>
              <Icon name={t.icon} size={19} /> {t.label}
            </a>
          ))}
        </div>
        <div className="spacer" />
        <div className="faint" style={{ padding: '12px 16px' }}>{displayName ? `${displayName} · data stays in this browser` : 'Private and on-device'}</div>
      </nav>
      <div className={cx('shell-main', inChat && 'no-tabbar')}>
        <Screen route={route} />
      </div>
      <nav className={cx('tabbar', inChat && 'hidden')} aria-label="Tabs">
        {TABS.map((t) => (
          <a key={t.tab} href={href(t.route)} aria-current={active === t.tab ? 'page' : undefined}>
            <Icon name={t.icon} size={22} />
            {t.label}
          </a>
        ))}
      </nav>
    </div>
  );
}
