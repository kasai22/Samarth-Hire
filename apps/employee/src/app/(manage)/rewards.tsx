// Samarth Rewards dashboard (brief §9, D-67, D-74): code and link, WhatsApp / native sharing, progress
// to the next ₹100, referral counts, pending / unlocked / in review / paid balances, reward and
// payout history, and the payout request. Every number comes from my_rewards (server-side ledger).
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useTranslations } from 'use-intl';

import type * as api from '@/lib/api';
import { formatRupees, timestampToDisplayDate } from '@/lib/format';
import { referralLink } from '@/lib/referral-link';
import { useErrorMessage } from '@/features/onboarding/hooks';
import { PayoutSheet } from '@/features/rewards/PayoutSheet';
import { useRewards, useShareReferral } from '@/features/rewards/hooks';
import { useTheme } from '@/providers/AppProviders';
import { FormScreen } from '@/ui/chrome';
import { ProgressBar, Section } from '@/ui/forms';
import { Banner, Button, EmptyState, Text } from '@/ui/primitives';

const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

function Stat({ label, value, testID }: { label: string; value: string; testID?: string }) {
  const { color, space, radius } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}`}
      testID={testID}
      style={{
        flexBasis: '47%',
        flexGrow: 1,
        padding: space[3],
        gap: 2,
        borderRadius: radius.md,
        backgroundColor: color.surfaceSunken,
      }}
    >
      <Text variant="h3">{value}</Text>
      <Text variant="caption" tone="inkMuted">
        {label}
      </Text>
    </View>
  );
}

function PayoutStatus({ status }: { status: api.PayoutStatus }) {
  const t = useTranslations('employee.rewards.payoutStatus');
  const { color, space, radius } = useTheme();
  const palette = {
    requested: { bg: color.infoBg, fg: color.info },
    approved: { bg: color.gold100, fg: color.goldText },
    rejected: { bg: color.surfaceSunken, fg: color.inkMuted },
    paid: { bg: color.successBg, fg: color.success },
  }[status];
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        paddingHorizontal: space[2],
        paddingVertical: 2,
        borderRadius: radius.pill,
        backgroundColor: palette.bg,
      }}
    >
      <Text variant="caption" weight={600} style={{ color: palette.fg }}>
        {t(status)}
      </Text>
    </View>
  );
}

function Dashboard({ r }: { r: api.Rewards }) {
  const t = useTranslations('employee.rewards');
  const { color, space, radius } = useTheme();
  const share = useShareReferral();
  const [payout, setPayout] = useState(false);
  const block = formatRupees(r.rules.amount_per_referral * r.rules.block_size);
  const b = r.balances;
  const canRequest = !r.open_payout && b.available >= r.rules.min_payout;
  const open = r.payouts.find((p) => p.status === 'requested' || p.status === 'approved');

  return (
    <>
      <View
        style={{
          padding: space[4],
          gap: space[2],
          borderRadius: radius.lg,
          backgroundColor: color.brandGreen,
        }}
      >
        <Text variant="h2" tone="onBrand" accessibilityRole="header">
          {t('hero', { count: r.rules.block_size, amount: block })}
        </Text>
        <Text variant="bodySm" tone="onBrand">
          {t('heroBody', {
            per: formatRupees(r.rules.amount_per_referral),
            count: r.rules.block_size,
            amount: block,
          })}
        </Text>
      </View>

      <Section title={t('yourCode')}>
        <Text
          variant="h1"
          tone="brandGreen"
          style={{ letterSpacing: 4, textAlign: 'center' }}
          testID="referral-code-value"
          selectable
        >
          {r.code}
        </Text>
        <Text variant="caption" tone="inkMuted" style={{ textAlign: 'center' }} selectable>
          {referralLink(r.code)}
        </Text>
        <Button
          icon="send"
          label={t('shareWhatsApp')}
          onPress={() => void share(r.code, 'whatsapp')}
          testID="share-whatsapp"
        />
        <Button
          variant="secondary"
          icon="share"
          label={t('shareOther')}
          onPress={() => void share(r.code, 'native')}
          testID="share-native"
        />
      </Section>

      <Section title={t('progressTitle')}>
        <ProgressBar
          value={r.progress.in_block / r.rules.block_size}
          label={t('progress', { done: r.progress.in_block, total: r.rules.block_size })}
        />
        <Text variant="body" testID="rewards-next">
          {r.progress.next_unlock_at
            ? t('unlocksOn', {
                amount: block,
                date: timestampToDisplayDate(r.progress.next_unlock_at),
              })
            : t('remaining', { count: r.progress.remaining, amount: block })}
        </Text>
      </Section>

      <Section title={t('balanceTitle')}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          <Stat
            label={t('balance.pending')}
            value={formatRupees(b.pending)}
            testID="balance-pending"
          />
          <Stat
            label={t('balance.available')}
            value={formatRupees(b.available)}
            testID="balance-available"
          />
          <Stat
            label={t('balance.inReview')}
            value={formatRupees(b.in_review)}
            testID="balance-in-review"
          />
          <Stat label={t('balance.paid')} value={formatRupees(b.paid)} testID="balance-paid" />
        </View>
        <Text variant="caption" tone="inkMuted">
          {t('balanceHelp', { days: r.rules.hold_days })}
        </Text>
        {open ? (
          <Banner
            tone="info"
            icon="clock"
            title={t('payoutOpen', { amount: formatRupees(open.amount) })}
          />
        ) : (
          <Button
            label={t('requestPayout')}
            disabled={!canRequest}
            onPress={() => setPayout(true)}
            testID="request-payout"
          />
        )}
        {!open && !canRequest ? (
          <Text variant="caption" tone="inkMuted">
            {t('minPayout', { amount: formatRupees(r.rules.min_payout) })}
          </Text>
        ) : null}
      </Section>

      <Section title={t('countsTitle')}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          <Stat label={t('counts.shared')} value={String(r.counts.shared)} />
          <Stat label={t('counts.joined')} value={String(r.counts.joined)} />
          <Stat label={t('counts.completed')} value={String(r.counts.completed)} />
          <Stat
            label={t('counts.eligible')}
            value={String(r.counts.eligible)}
            testID="count-eligible"
          />
        </View>
        {r.counts.in_review ? (
          <Text variant="bodySm" tone="inkMuted">
            {t('inReviewNote', { count: r.counts.in_review })}
          </Text>
        ) : null}
      </Section>

      <Section title={t('historyTitle')}>
        {r.history.length ? (
          r.history.map((h, i) => (
            <View
              key={`${h.type}-${h.at}-${i}`}
              style={{ flexDirection: 'row', gap: space[3], alignItems: 'center' }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="body">{t(`entry.${h.type}`, { block: h.block_no ?? 0 })}</Text>
                <Text variant="caption" tone="inkMuted">
                  {timestampToDisplayDate(h.at)}
                </Text>
              </View>
              <Text variant="label">{formatRupees(h.amount)}</Text>
            </View>
          ))
        ) : (
          <Text variant="bodySm" tone="inkMuted">
            {t('historyEmpty')}
          </Text>
        )}
      </Section>

      <Section title={t('payoutsTitle')}>
        {r.payouts.length ? (
          r.payouts.map((p) => (
            <View key={p.id} style={{ gap: space[1] }} testID={`payout-${p.status}`}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
                <Text variant="label" style={{ flex: 1 }}>
                  {formatRupees(p.amount)} · {p.upi}
                </Text>
                <PayoutStatus status={p.status} />
              </View>
              <Text variant="caption" tone="inkMuted">
                {p.status === 'paid' && p.paid_at
                  ? t('paidOn', { date: timestampToDisplayDate(p.paid_at) })
                  : t('requestedOn', { date: timestampToDisplayDate(p.requested_at) })}
              </Text>
              {p.note ? (
                <Text variant="caption" tone="inkMuted">
                  {t('rejectedReason', { note: p.note })}
                </Text>
              ) : null}
            </View>
          ))
        ) : (
          <Text variant="bodySm" tone="inkMuted">
            {t('payoutsEmpty')}
          </Text>
        )}
      </Section>

      <Section title={t('rulesTitle')}>
        {(['rule1', 'rule2', 'rule3', 'rule4', 'rule5'] as const).map((k) => (
          <Text key={k} variant="bodySm">
            {`• ${t(`rules.${k}`, {
              per: formatRupees(r.rules.amount_per_referral),
              count: r.rules.block_size,
              amount: block,
              days: r.rules.hold_days,
            })}`}
          </Text>
        ))}
      </Section>

      {payout ? <PayoutSheet amount={b.available} onClose={() => setPayout(false)} /> : null}
    </>
  );
}

export default function RewardsScreen() {
  const t = useTranslations('employee.rewards');
  const tc = useTranslations('common');
  const { color } = useTheme();
  const message = useErrorMessage();
  const q = useRewards();
  return (
    <FormScreen title={t('title')} onBack={back}>
      {q.isPending ? (
        <ActivityIndicator
          size="large"
          color={color.brandGreen}
          accessibilityLabel={tc('states.loading')}
        />
      ) : q.error ? (
        <EmptyState
          icon="wifi-off"
          title={tc('states.errorTitle')}
          body={message(q.error)}
          action={<Button label={tc('actions.retry')} onPress={() => void q.refetch()} />}
        />
      ) : (
        <Dashboard r={q.data} />
      )}
    </FormScreen>
  );
}
