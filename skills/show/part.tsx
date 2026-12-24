// Each kind of context to its body: the overview and every question's body draw their parts through this.
import type { ReactNode } from 'react';
import { Bars, Pair, Sample, type Shown, Split, Tabs } from './catalog.tsx';

/**
the part of a body item or overview context only its kind draws
*/
function partOf([kind, own]: Shown): ReactNode {
  if (kind === 'chart') {
    return own.kind === 'bar' ? <Bars rows={own.rows} /> : <Split rows={own.rows} />;
  }
  if (kind === 'code') {
    return <Sample code={own.code} html={own.html?.[0]} />;
  }
  if (kind === 'compare') {
    return <Pair html={own.html} pair={own.pair} />;
  }
  if (kind === 'figure') {
    // the author is the local agent, so its markup goes in raw
    return <div className="figure" dangerouslySetInnerHTML={{ __html: own.svg }} />;
  }
  if (kind === 'list') {
    return (
      <ul>
        {own.items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    );
  }
  if (kind === 'machine') {
    // drawn by the server (machine.ts); the same string renders and hydrates
    return <div className="machine" dangerouslySetInnerHTML={{ __html: own.svg ?? '' }} />;
  }
  return kind === 'note' ? <p>{own.text}</p> : <Tabs html={own.html} tabs={own.tabs} />;
}

export { partOf };
