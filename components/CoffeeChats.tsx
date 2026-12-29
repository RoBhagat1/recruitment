import type { CoffeeChat } from '@/lib/db';

export function CoffeeChatList({ chats, compact = false }: { chats: CoffeeChat[]; compact?: boolean }) {
  const text = compact ? 'text-xs' : 'text-sm';
  return (
    <div className="space-y-3">
      {chats.map((c, i) => (
        <div key={i} className={i > 0 ? 'pt-3 border-t border-amber-100' : ''}>
          <p className={`${text} font-medium text-gray-800`}>
            {c.member || 'Unknown member'}
            {c.chatDate && <span className="font-normal text-gray-400"> · {c.chatDate}</span>}
          </p>
          <div className="mt-1 space-y-1">
            {c.notes.map((n) => (
              <p key={n.label} className={`${text} text-gray-700 whitespace-pre-wrap`}>
                <span className="text-gray-500 font-medium">{n.label}: </span>
                {n.value}
              </p>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
