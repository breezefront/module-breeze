(function () {
    'use strict';

    const GLOBAL_SHARE = '0';

    var options = {},
        storage = $.storage.ns('mage-cache-storage'),
        storageInvalidation = $.storage.ns('mage-cache-storage-section-invalidation'),
        sectionConfig = $.sections,
        disposableSubscriptions = new WeakMap(),
        customerData,
        deferred = $.Deferred();

    $.breeze.url.setBaseUrl(window.BASE_URL);
    options.sectionLoadUrl = $.breeze.url.build('customer/section/load');

    /**
     * @param {Object} settings
     */
    function invalidateCacheBySessionTimeOut(settings) {
        var date = new Date(Date.now() + parseInt(settings.cookieLifeTime, 10) * 1000);

        if (new Date(storage.get('mage-cache-timeout')) < new Date()) {
            storage.removeAll();
        }

        storage.set('mage-cache-timeout', date);
    }

    /**
     * Invalidate Cache By Close Cookie Session
     */
    function invalidateCacheByCloseCookieSession() {
        var isLoggedIn = parseInt(options.isLoggedIn, 10) || 0,
            loginStorage = $.localStorage;

        if (!$.cookies.get('mage-cache-sessid')) {
            storage.removeAll();
        }

        if (options.customerShare === GLOBAL_SHARE) {
            loginStorage = $.cookieStorage;
        }

        if (!loginStorage.isSet('mage-customer-login')) {
            loginStorage.set('mage-customer-login', isLoggedIn);
        }
        if (loginStorage.get('mage-customer-login') !== isLoggedIn) {
            loginStorage.set('mage-customer-login', isLoggedIn);
            storage.removeAll();
        }

        $.cookies.set('mage-cache-sessid', true, {
            domain: false
        });
    }

    /**
     * @return {Boolean}
     */
    function isNewGuest() {
        return !parseInt(options.isLoggedIn, 10) &&
            // set by the first POST
            !$.cookies.get('private_content_version') &&
            // cart restored from email link
            !window.checkoutConfig?.quoteItemData?.length &&
            // data saved on previous pages
            !_.without(storage.keys(), 'mage-cache-timeout').length;
    }

    /**
     * New cookie must list all sections, or the missing ones will never be loaded.
     *
     * @return {Object}
     */
    function getSectionDataIds() {
        var sectionDataIds = $.cookies.getJson('section_data_ids') || {};

        return _.isEmpty(sectionDataIds) ?
            Object.fromEntries($.sections.getSectionNames().map(name => [name, 0])) :
            sectionDataIds;
    }

    ko.extenders.disposableCustomerData = function (target, sectionName) {
        var sectionDataIds, newSectionDataIds = {};

        if (!disposableSubscriptions.has(target)) {
            disposableSubscriptions.set(target, {});
        }

        if (disposableSubscriptions.get(target)[sectionName]) {
            return target;
        }

        disposableSubscriptions.get(target)[sectionName] = target.subscribe(function () {
            setTimeout(function () {
                storage.remove(sectionName);
                sectionDataIds = $.cookieStorage.getJson('section_data_ids') || {};
                // eslint-disable-next-line max-nested-callbacks
                _.each(sectionDataIds, function (data, name) {
                    if (name !== sectionName) {
                        newSectionDataIds[name] = data;
                    }
                });
                $.cookieStorage.setJson('section_data_ids', newSectionDataIds, {
                    domain: false
                });
            }, 3000);
        });

        return target;
    };

    customerData = {
        data: {},

        initialize: function (settings) {
            options = settings;
            customerData.initStorage();
            invalidateCacheBySessionTimeOut(settings);
            invalidateCacheByCloseCookieSession();
            customerData.init();
            deferred.resolve();
            $(document).trigger('customerData:afterInitialize');
        },

        init: function () {
            var sectionNames;

            $.each(storage.get(), function (name, value) {
                customerData.set(name, value);
            });

            // store switcher
            if ($.cookies.get('section_data_clean')) {
                $.cookies.set('section_data_clean', '');

                return this.reload([], true);
            }

            // magento bugfix for deprecated/removed cookie
            if (options.expirableSectionNames &&
                _.isEmpty($.cookies.getJson('section_data_ids') || {}) &&
                !isNewGuest()
            ) {
                return this.reload([], true);
            }

            sectionNames = this.getExpiredSectionNames();

            if (sectionNames.length > 0) {
                this.reload(sectionNames);
            }
        },

        // deprecated
        create: function () {
            this.init();
        },

        initStorage: function () {
            // dummy method for luma compatibility
        },

        /**
         * @return {Array}
         */
        getExpiredSectionNames: function () {
            var expiredSectionNames = storageInvalidation.keys(),
                cookieSectionTimestamps = $.cookies.getJson('section_data_ids') || {},
                sectionLifetime = options.expirableSectionLifetime * 60,
                currentTimestamp = Math.floor(Date.now() / 1000),
                sectionData;

            // process sections that can expire due to lifetime constraints
            _.each(options.expirableSectionNames, function (sectionName) {
                sectionData = storage.get(sectionName);

                if (sectionData && sectionData.data_id + sectionLifetime <= currentTimestamp) {
                    expiredSectionNames.push(sectionName);
                }
            });

            // process sections that can expire due to storage information inconsistency
            _.each(cookieSectionTimestamps, function (cookieSectionTimestamp, sectionName) {
                sectionData = storage.get(sectionName);

                if (!sectionData || sectionData.data_id != cookieSectionTimestamp) { //eslint-disable-line
                    expiredSectionNames.push(sectionName);
                }
            });

            // remove expired section names of previously installed/enable modules
            expiredSectionNames = _.intersection(expiredSectionNames, $.sections.getSectionNames());

            return _.uniq(expiredSectionNames);
        },

        get: function (name) {
            if (!this.data[name]) {
                this.data[name] = ko.observable({});
            }

            return this.data[name];
        },

        set: function (name, section) {
            this.get(name)(section);
        },

        /**
         * @param {Array} sections
         * @param {Boolean} forceNewSectionTimestamp
         */
        reload: function (sections, forceNewSectionTimestamp) {
            var params = {};

            if (!options) {
                return this.invalidate(sections);
            }

            sections = $.sections.filterClientSideSections(sections || []);

            if (sections.length && !sections.includes('*')) {
                params.sections = sections.join(',');
            }

            if (forceNewSectionTimestamp) {
                params.force_new_section_timestamp = true;
            }

            return $.request.get({
                url: options.sectionLoadUrl,
                data: params,
                accept: 'json'
            }).then(async function (data) {
                var sectionDataIds = getSectionDataIds();

                await $.breezemap.uiRegistry.promise('messages');

                $(document).trigger('customer-data-reload', {
                    sections: sections,
                    response: data
                });

                $.each(data, function (sectionName, sectionData) {
                    sectionDataIds[sectionName] = sectionData.data_id;
                    storage.set(sectionName, sectionData);
                    storageInvalidation.remove(sectionName);
                    $.customerData.set(sectionName, sectionData);
                });

                $.cookies.setJson('section_data_ids', sectionDataIds, {
                    domain: false
                });

                return data;
            });
        },

        /**
         * @param {Array} sections
         */
        invalidate: function (sections) {
            var sectionDataIds = getSectionDataIds();

            sections = _.contains(sections, '*') ?
                $.sections.getSectionNames() : sections;

            $(document).trigger('customer-data-invalidate', {
                sections: sections
            });

            storage.remove(sections);

            // Invalidate section in cookie (increase version of section with 1000)
            $(sections)
                .filter(function () {
                    return !$.sections.isClientSideSection(this);
                })
                .each(function () {
                    sectionDataIds[this] += 1000;
                    storageInvalidation.set(this, true);
                });

            $.cookies.setJson('section_data_ids', sectionDataIds, {
                domain: false
            });
        },

        getInitCustomerData: function () {
            return deferred.promise();
        },

        onAjaxComplete: function (jsonResponse, settings) {
            var sections,
                redirects = ['redirect', 'backUrl'];

            if (settings.type.match(/post|put|delete/i)) {
                sections = sectionConfig.getAffectedSections(settings.url);

                if (sections && sections.length) {
                    this.invalidate(sections);

                    if (_.isObject(jsonResponse) && !_.isEmpty(_.pick(jsonResponse, redirects))) { //eslint-disable-line
                        return;
                    }
                    this.reload(sections, true);
                }
            }
        },

        'Magento_Customer/js/customer-data': function (settings) {
            this.initialize(settings);
        }
    };

    $.customerData = $.breezemap['Magento_Customer/js/customer-data'] = customerData;
    window.customerData = window.customerData || customerData;

    $(document).on('customerData:reload', function (event, data) {
        customerData.reload(data.sections, data.forceNewSectionTimestamp);
    });

    $(document).on('customerData:invalidate', function (event, data) {
        customerData.invalidate(data.sections);
    });

    $(document).on('ajaxComplete', function (event, data) {
        customerData.onAjaxComplete(data.response.body, data.settings);
    });

    /**
     * Re-run section staleness checks when the page is restored from the BFCache so that
     * the cart counter and other section-driven UI reflect any changes made while the page
     * was cached (e.g. adding to cart on another page).
     *
     * Also compares the PHP-rendered login state (baked into the page at render time) with the
     * current state in localStorage. If they differ the user logged in or out on another page
     * while this one was cached, so a full reload is needed to get fresh server-rendered HTML.
     */
    $(window).on('pageshow', function (event) {
        var backendLoggedIn, cacheStorage, customerSection, frontendLoggedIn;

        if (event.persisted) {
            customerData.init();

            backendLoggedIn = Boolean(parseInt(options.isLoggedIn, 10) || 0);
            frontendLoggedIn = false;

            try {
                cacheStorage = localStorage.getItem('mage-cache-storage');

                // eslint-disable-next-line max-depth
                if (cacheStorage) {
                    customerSection = JSON.parse(cacheStorage).customer || null;
                    frontendLoggedIn = Boolean(customerSection && customerSection.firstname);
                }
            } catch (e) {
                // Ignore JSON parse errors
            }

            if (frontendLoggedIn !== backendLoggedIn) {
                window.location.reload();
            }
        }
    });

    $(document).on('submit', function (event) {
        var names;

        if (!$(event.target).attr('method')?.match(/post|put|delete/i)) {
            return;
        }

        names = sectionConfig.getAffectedSections(event.target.action);

        if (!names.length) {
            return;
        }

        customerData.invalidate(names);
        $.storage.remove(names);
    });
})();
