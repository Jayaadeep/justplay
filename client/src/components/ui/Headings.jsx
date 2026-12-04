import { ChevronLeft } from 'lucide-react';
import { Button, IconButton } from '@/components/ui/Button';
import './Headings.css';

export function PageHeading({ title, detail, back, aside }) {
  return (
    <header className="page-heading">
      {back && (
        <IconButton
          label="Go back"
          to={typeof back === 'string' ? back : undefined}
          onClick={typeof back === 'function' ? back : undefined}
        >
          <ChevronLeft />
        </IconButton>
      )}
      <div>
        <h1>{title}</h1>
        {detail && <p>{detail}</p>}
      </div>
      {aside && <div className="page-heading-aside">{aside}</div>}
    </header>
  );
}

export function SectionHeading({ title, icon: Icon, to, label = 'See all', action, tone }) {
  return (
    <header className={'section-heading ' + (tone || '')}>
      <h2>
        {Icon && <Icon size={20} />} {title}
      </h2>
      {to && (
        <Button variant="ghost" to={to}>
          {label}
        </Button>
      )}
      {action}
    </header>
  );
}
