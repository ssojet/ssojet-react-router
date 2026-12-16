import { SignInButton, SignOutButton, useUser } from '../../../../../src/index'

export default function Home() {
  const user = useUser()
  return (
    <main>
      <p id="status">{user ? `in:${user.email}` : 'out'}</p>
      {user ? (
        <SignOutButton returnTo="/bye" className="sign-out">
          Leave
        </SignOutButton>
      ) : (
        <SignInButton returnTo="/protected" loginHint="ada@example.com" className="sign-in" />
      )}
    </main>
  )
}
