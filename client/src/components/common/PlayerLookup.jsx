import { useState } from 'react';
import { ChevronRight, Search, UserPlus } from 'lucide-react';
import { Avatar, Button, EmptyState, ErrorState, Field, Skeleton } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { useResource } from '@/hooks/useResource';
import './PlayerLookup.css';

export function PlayerLookup({
  onPick,
  onAddGuest,
  exclude = [],
  placeholder = 'Search player name or username',
}) {
  const [query, setQuery] = useState('');
  const value = useDebounce(query.trim());
  const result = useResource(
    value.length >= 1 ? '/users/search?q=' + encodeURIComponent(value) : null,
    [],
  );
  const players =
    value.length >= 1 ? result.data.filter((user) => !exclude.includes(user._id)) : [];
  return (
    <div className="stack-sm">
      <Field
        label={placeholder}
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        end={<Search size={19} />}
      />
      {result.pending && value.length >= 1 ? (
        <Skeleton />
      ) : result.error && value.length >= 1 ? (
        <ErrorState error={result.error} retry={result.reload} />
      ) : (
        players.map((user) => (
          <button
            type="button"
            className="list-row"
            key={user._id}
            onClick={() => {
              onPick(user);
              setQuery('');
            }}
          >
            <Avatar person={user} />
            <span className="list-row-text">
              <strong>{user.name}</strong>
              <small>@{user.username}</small>
            </span>
            <ChevronRight size={18} />
          </button>
        ))
      )}
      {value.length >= 1 && !result.pending && !result.error && !players.length && (
        <EmptyState
          icon={UserPlus}
          title="No registered players found"
          action={onAddGuest && value.length >= 2 ? `Add "${value}" as guest` : undefined}
          onAction={
            onAddGuest && value.length >= 2
              ? () => {
                  onAddGuest(value);
                  setQuery('');
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

export function ChoiceList({ items, selected, onPick }) {
  return items.length ? (
    items.map((item) => (
      <Button
        key={item.id}
        variant={selected === item.id ? 'primary' : 'secondary'}
        className="choice-row"
        onClick={() => onPick(item.id)}
      >
        {item.person && <Avatar person={item.person} size={30} />}
        {item.label}
        <ChevronRight size={17} />
      </Button>
    ))
  ) : (
    <p className="muted">There are no eligible players.</p>
  );
}
