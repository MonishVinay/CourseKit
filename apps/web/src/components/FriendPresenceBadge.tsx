import type { FriendPresenceCount } from '@coursekit/shared';
import { Users } from 'lucide-react';

export function FriendPresenceBadge({
  presence,
  compact = false,
}: {
  presence?: FriendPresenceCount;
  compact?: boolean;
}) {
  if (!presence || presence.friendsCount === 0) return null;

  const hintsText = presence.hints.join(', ');
  const tooltip = `${presence.friendsCount} ${presence.friendsCount === 1 ? 'friend' : 'friends'} (${presence.mutualsCount} ${presence.mutualsCount === 1 ? 'mutual' : 'mutuals'}): ${hintsText}`;

  return (
    <span
      tabIndex={0}
      data-testid="friend-presence-badge"
      title={tooltip}
      aria-label={tooltip}
      className="group/friend relative inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-900 cursor-help focus:outline-none focus:ring-2 focus:ring-violet-400"
    >
      <Users className="w-2.5 h-2.5 text-violet-700 shrink-0" />
      {compact ? (
        <span>
          {presence.friendsCount}F{presence.mutualsCount > 0 ? `·${presence.mutualsCount}M` : ''}
        </span>
      ) : (
        <span>
          {presence.friendsCount} {presence.friendsCount === 1 ? 'friend' : 'friends'}
          {presence.mutualsCount > 0 ? ` · ${presence.mutualsCount} mutual` : ''}
        </span>
      )}

      {/* Hover / Focus popover showing first 5 letters of each friend's name or username */}
      <span
        role="tooltip"
        className="pointer-events-none hidden group-hover/friend:block group-focus/friend:block absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 z-40 w-max max-w-[220px] rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-white shadow-lg whitespace-normal text-left"
      >
        <span className="block text-[10px] text-zinc-300 mb-0.5">
          {presence.friendsCount} {presence.friendsCount === 1 ? 'friend' : 'friends'} ·{' '}
          {presence.mutualsCount} {presence.mutualsCount === 1 ? 'mutual' : 'mutuals'}
        </span>
        <span className="font-mono-code font-semibold text-violet-200">{hintsText}</span>
      </span>
    </span>
  );
}
