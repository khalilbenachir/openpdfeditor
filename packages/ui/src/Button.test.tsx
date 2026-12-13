import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Button } from './Button';

afterEach(cleanup);

describe('Button', () => {
  it('renders its label as a real button', () => {
    render(<Button>Edit a PDF</Button>);
    const button = screen.getByRole('button', { name: 'Edit a PDF' });
    expect(button.getAttribute('type')).toBe('button');
  });

  it('uses orange for the accent variant', () => {
    render(<Button variant="accent">Upgrade</Button>);
    expect(screen.getByRole('button').className).toContain('bg-brand-orange');
  });
});
