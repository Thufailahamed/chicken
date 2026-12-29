import { router } from 'expo-router';
import { Alert } from 'react-native';
import { Card, IconButton, Row, Screen, type IconName } from '../../components/ui';
import { useThemeMode, type ThemeMode } from '../../components/theme';
import { useAuth } from '../../lib/auth';
import { useLang, useT, type I18nKey } from '../../lib/i18n';

const GROUPS: [I18nKey, [IconName, I18nKey, I18nKey, string, string?][]][] = [
  ['more.business', [
    ['users', 'more.parties', 'more.partiesSub', '/parties', 'parties.read'],
    ['briefcase', 'more.commissions', 'more.commissionsSub', '/commissions', 'commissions.read'],
    ['package', 'more.inventory', 'more.inventorySub', '/inventory', 'inventory.read'],
    ['user-check', 'more.workers', 'more.workersSub', '/workers', 'workers.manage'],
  ]],
  ['more.insights', [
    ['pie-chart', 'more.reports', 'more.reportsSub', '/reports'],
    ['trending-up', 'more.predictions', 'more.predictionsSub', '/predictions'],
    ['bell', 'more.reminders', 'more.remindersSub', '/notifications'],
  ]],
  ['more.settings', [
    ['user', 'more.profile', 'more.profileSub', '/profile'],
    ['sliders', 'more.manage', 'more.manageSub', '/manage'],
    ['check-square', 'more.rules', 'more.rulesSub', '/settings', 'settings.manage'],
    ['refresh-cw', 'more.sync', 'more.syncSub', '/sync'],
  ]],
];

export default function More() {
  const can = useAuth((s) => s.can);
  const signOut = useAuth((s) => s.signOut);
  const t = useT();
  const { lang, setLang } = useLang();
  const { mode, setMode } = useThemeMode();
  const nextMode: Record<ThemeMode, ThemeMode> = { system: 'light', light: 'dark', dark: 'system' };
  const modeLabel: Record<ThemeMode, string> = { system: t('more.themeSystem'), light: t('more.themeLight'), dark: t('more.themeDark') };
  return (
    <Screen title={t('more.title')} left={<IconButton name="user" label="Profile" onPress={() => router.push('/profile')} />} right={<IconButton name="bell" label="Notifications" onPress={() => router.push('/notifications')} />}>
      {GROUPS.map(([titleKey, rows]) => (
        <Card key={titleKey} title={t(titleKey)}>
          {rows
            .filter((r) => !r[4] || can(r[4]))
            .map(([icon, labelKey, subKey, href]) => (
              <Row key={href} icon={icon} iconTone="green" left={t(labelKey)} sub={t(subKey)} onPress={() => router.push(href as never)} />
            ))}
        </Card>
      ))}
      <Card title={t('more.preferences')}>
        <Row
          icon={mode === 'dark' ? 'moon' : 'sun'}
          iconTone="green"
          left={t('more.appearance')}
          right={modeLabel[mode]}
          onPress={() => setMode(nextMode[mode])}
        />
        <Row
          icon="globe"
          iconTone="green"
          left={t('more.language')}
          right={lang === 'si' ? 'සිංහල' : 'English'}
          onPress={() => setLang(lang === 'en' ? 'si' : 'en')}
        />
        <Row
          icon="log-out"
          iconTone="danger"
          left={t('more.signOut')}
          onPress={() =>
            Alert.alert(t('more.signOutConfirm'), t('more.signOutBody'), [
              { text: t('common.cancel'), style: 'cancel' },
              { text: t('more.signOut'), style: 'destructive', onPress: () => void signOut() },
            ])
          }
        />
      </Card>
    </Screen>
  );
}
