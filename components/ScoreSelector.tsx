'use client';

interface Props {
  value: number | null;
  onChange: (score: number) => void;
  disabled?: boolean;
}

export default function ScoreSelector({ value, onChange, disabled }: Props) {
  return (
    <div className="flex gap-2" role="group" aria-label="Score 1 to 5">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          disabled={disabled}
          aria-pressed={value === n}
          onClick={() => onChange(n)}
          className={`w-11 h-11 rounded-full text-sm font-medium border transition-colors
            ${value === n
              ? 'bg-uma-rust border-uma-rust text-white'
              : 'bg-white border-gray-300 text-gray-700 hover:border-uma-rust hover:text-uma-rust'
            }
            ${disabled ? `cursor-default ${value === n ? '' : 'opacity-50'}` : 'cursor-pointer'}
          `}
        >
          {n}
        </button>
      ))}
    </div>
  );
}
