import { validateWikipediaLinks } from '../../functions/lessons/mediaFetchers.js';

describe('validateWikipediaLinks', () => {
    afterEach(() => { delete global.fetch; });

    test('rewrites links to canonical titles and strips dead links (keeping text)', async () => {
        global.fetch = jest.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                query: {
                    normalized: [{ from: 'photosynthesis', to: 'Photosynthesis' }],
                    pages: {
                        '1': { title: 'Photosynthesis' },
                        '-1': { title: 'Nonexistent Thing', missing: '' },
                    },
                },
            }),
        });
        const sections = [{
            type: 'content',
            body: 'See [photosynthesis](https://en.wikipedia.org/wiki/photosynthesis) and [this](https://en.wikipedia.org/wiki/Nonexistent_Thing).',
        }];
        await validateWikipediaLinks(sections);
        expect(sections[0].body).toContain('[photosynthesis](https://en.wikipedia.org/wiki/Photosynthesis)');
        expect(sections[0].body).toContain('this'); // text kept
        expect(sections[0].body).not.toContain('Nonexistent_Thing'); // dead link stripped
    });

    test('leaves links untouched when the API call fails', async () => {
        global.fetch = jest.fn().mockResolvedValue({ ok: false });
        const original = 'Read [Foo](https://en.wikipedia.org/wiki/Foo).';
        const sections = [{ type: 'content', body: original }];
        await validateWikipediaLinks(sections);
        expect(sections[0].body).toBe(original);
    });

    test('makes no network call when there are no wiki links', async () => {
        global.fetch = jest.fn();
        const sections = [{ type: 'content', body: 'No links here.' }];
        await validateWikipediaLinks(sections);
        expect(global.fetch).not.toHaveBeenCalled();
    });
});
