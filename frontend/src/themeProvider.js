import api from './api';
import { HexToRgb } from './functions/hexToRgb';
import { createContext, useEffect, useState } from 'react';
export const ThemeContext = createContext();

const DEFAULT_THEME = 'dark';
const DEFAULT_THEMES = ['dark','blue','green','white','purple','red'];
//Must match the theme palettes in variables.css (used for the settings swatches)
const DEFAULT_THEME_COLORS = {
	dark: { dark: '#14181f', darkest: '#0b0d11', medium: '#1f2530', light: '#8b93a7', lightest: '#f4f6fa' },
	blue: { dark: '#121d33', darkest: '#0a1120', medium: '#1d2c4c', light: '#8294b8', lightest: '#f0f4fc' },
	green: { dark: '#0e1f16', darkest: '#07120c', medium: '#16301f', light: '#7e9c8b', lightest: '#eef6f0' },
	purple: { dark: '#240343', darkest: '#13001c', medium: '#35085e', light: '#5b1e7a', lightest: '#ffffff' },
	red: { dark: '#251414', darkest: '#160b0b', medium: '#382020', light: '#a98884', lightest: '#f6efee' },
	white: { dark: '#ffffff', darkest: '#e9ecf1', medium: '#dde2ea', light: '#5f6776', lightest: '#181c23' }
};

const applyTheme = (theme) => {
	if (typeof theme === 'string' && DEFAULT_THEMES.includes(theme)) {
		document.body.className = theme;
		//Default themes are fully defined in variables.css — clear any inline
		//overrides left by a custom theme so the stylesheet values apply
		Object.keys(DEFAULT_THEME_COLORS.dark).forEach(key => {
			document.documentElement.style.removeProperty(`--${key}`);
		});
	} else if (theme && typeof theme === 'object') {
		document.body.className = '';
		Object.entries(theme).forEach(([key, value]) => {
			//Convert hex colors to sRGB for consistency across devices
			const cssColor = value.startsWith('#') ? `color(srgb ${HexToRgb(value)})` : value;
			document.documentElement.style.setProperty(`--${key}`, cssColor);
		});
	}
};

export const ThemeProvider = ({ children }) => {
	const [theme, setTheme] = useState(() => {
		try {
			const user = JSON.parse(localStorage.getItem("user"));
			const userTheme = user?.theme;
			if (typeof userTheme === 'string' && userTheme.startsWith('{')) {
				return JSON.parse(userTheme);
			}
			return userTheme || DEFAULT_THEME;
		} catch {
			return DEFAULT_THEME;
		}
	});
	
	useEffect(() => {
		applyTheme(theme);
	}, [theme]);

	const refreshTheme = () => {
		try {
			const user = JSON.parse(localStorage.getItem("user"));
			if (user?.theme) {
				const themeToApply = typeof user.theme === 'string' && user.theme.startsWith('{') 
					? JSON.parse(user.theme) 
					: user.theme;
				setTheme(themeToApply);
				applyTheme(themeToApply); 
			} else {
				setTheme(DEFAULT_THEME);
				applyTheme(DEFAULT_THEME);
			}
		} catch {
			setTheme(DEFAULT_THEME);
			applyTheme(DEFAULT_THEME);
		}
	};

	const updateTheme = async (newTheme) => {
		try {
			await api.post('/change_theme', { theme: newTheme });
			const user = JSON.parse(localStorage.getItem("user")) || {};
			user.theme = newTheme;
			localStorage.setItem("user", JSON.stringify(user));
			setTheme(newTheme);
		} catch (error) {
			console.error('Error updating theme');
		}
	};

	return (
		<ThemeContext.Provider value={{ defaultThemeColors: DEFAULT_THEME_COLORS, refreshTheme, setTheme: updateTheme, theme, themes: DEFAULT_THEMES }}>
			{children}
		</ThemeContext.Provider>
	);
};

export { DEFAULT_THEME_COLORS, DEFAULT_THEME, applyTheme };