(() => {
    'use strict';

    var promises = {};

    function processMatchedLoadRule(loadRules, alias, callback) {
        callback = callback || (() => {
            require([alias], () => {
                // $(document).trigger('contentUpdated');
            });
        });

        if (loadRules.onInteraction) {
            $.lazy(callback);
        } else {
            callback();
        }
    }

    function processOnRevealRules(loadRules, alias, callback) {
        if (!loadRules?.onReveal) {
            return;
        }

        setTimeout(() => {
            var observer,
                revealed = false;

            $.async(loadRules.onReveal.join(','), (el) => {
                if (revealed) {
                    return;
                }

                if (observer) {
                    return observer.observe(el);
                }

                observer = $.onReveal(el, () => {
                    revealed = true;
                    observer.disconnect();
                    processMatchedLoadRule(loadRules, alias, callback);
                }, {
                    rootMargin: '120px',
                });
            });
        });
    }

    function processOnEventRules(loadRules, alias, callback) {
        if (!loadRules?.onEvent) {
            return;
        }

        $.each(loadRules.onEvent, (i, eventAndSelector) => {
            var parts = eventAndSelector.split(' '),
                eventName = parts.shift(),
                selector = parts.join(' ');

            $(document).one(eventName, selector, () => {
                processMatchedLoadRule(loadRules, alias, callback);
            });
        });
    }

    function processOnDomRules(loadRules, alias, callback) {
        if (!loadRules?.onDom) {
            return;
        }

        $.async(loadRules.onDom.join(','), () => {
            processMatchedLoadRule(loadRules, alias, callback);
        });
    }

    function processLoadRules(loadRules, alias, callback) {
        processOnRevealRules(loadRules, alias, callback);
        processOnEventRules(loadRules, alias, callback);
        processOnDomRules(loadRules, alias, callback);
    }

    $(document).on('breeze:load', () => {
        $.each($.breeze.jsconfig, (alias, values) => {
            processLoadRules(values.load, alias);
        });
    });

    $(document).on('bundle:load', (event, bundle) => {
        require(
            Object.entries($.breeze.jsbundles[bundle] || {})
                .filter(([, values]) => !values.load)
                .map(([alias]) => alias)
        );
    });

    $(document).on('bundle:autoload', (event, bundle) => {
        require(
            Object.entries($.breeze.jsbundles[bundle] || {})
                .filter(([, values]) => values.autoload && !values.load)
                .map(([alias]) => alias)
        );
    });

    $.breezemap.loadComponent = function (alias, respectLoadRules) {
        var loadRules = $.breeze.jsconfig[alias]?.load || {},
            useLoadRules = respectLoadRules && !_.isEmpty(_.pick(loadRules, 'onReveal', 'onEvent', 'onDom')),
            // Keep rule-based promise separately, so it will not block direct calls that must load immediately
            key = useLoadRules ? `${alias}|rules` : alias,
            result = promises[alias] || promises[key];

        if (!result) {
            result = promises[key] = new Promise(resolve => {
                var callback = () => require([alias], () => {
                    resolve($.breezemap.__get(alias));
                });

                if (useLoadRules) {
                    processLoadRules(loadRules, alias, callback);
                } else if (loadRules.onInteraction) {
                    $.lazy(callback);
                } else {
                    callback();
                }
            });
        }

        return result;
    };
})();
