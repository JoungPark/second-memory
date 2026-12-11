import { signInCopy } from '@second-memory/ui';

import { LoginButton } from './LoginButton';
import styles from './SignInScreen.module.css';

export function SignInScreen() {
  return (
    <main className={styles.screen}>
      <div className={styles.layout}>
        <header className={styles.intro}>
          <p className={styles.brand}>
            <span className={styles.book} aria-hidden="true" />
            {signInCopy.productName}
          </p>
          <h1 className={styles.headline}>
            {signInCopy.headline} <em>{signInCopy.headlineEmphasis}</em>
          </h1>
          <p className={styles.description}>{signInCopy.description}</p>
        </header>

        <div className={styles.examples}>
          <figure className={styles.note}>
            <figcaption>{signInCopy.note.label}</figcaption>
            <blockquote>{signInCopy.note.text}</blockquote>
          </figure>
          <span className={styles.connector} aria-hidden="true">
            ↓
          </span>
          <figure className={styles.question}>
            <figcaption>{signInCopy.question.label}</figcaption>
            <blockquote>{signInCopy.question.text}</blockquote>
          </figure>
        </div>

        <div className={styles.action}>
          <LoginButton />
        </div>
      </div>
    </main>
  );
}
