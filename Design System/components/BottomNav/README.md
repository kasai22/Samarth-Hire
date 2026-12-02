Android primary navigation between 4 top-level destinations: Jobs, Applications, Saved, Profile.

**Figma:** Component `BottomNavItem` · `Active=False|True`, Boolean `Badge`; `BottomNav` Auto Layout horizontal, fill, height `bottomnav-h` + system inset.

**Rules:** active item = `green-100` pill + bold label, never colour alone. Labels always visible. Badge counts unread application updates. Hide on scroll down only inside long lists; never hide on forms.
